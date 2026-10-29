import type { PostHog } from "posthog-js";

export type SupportApi = Pick<
  PostHog["conversations"],
  | "getTickets"
  | "getMessages"
  | "sendMessage"
  | "markAsRead"
  | "requestRestoreLink"
  | "getCurrentTicketId"
>;
export type SupportTicket = NonNullable<
  Awaited<ReturnType<SupportApi["getTickets"]>>
>["results"][number];
export type SupportMessage = NonNullable<
  Awaited<ReturnType<SupportApi["getMessages"]>>
>["messages"][number];

export type SupportChatState = {
  tickets: SupportTicket[];
  count: number;
  ticketId: string | null;
  view: "tickets" | "conversation" | "recover";
  messages: SupportMessage[];
  ticketStatus: string;
  loading: boolean;
  sending: boolean;
  error: string | null;
  draft: string;
  uncertain: boolean;
  recoverySent: boolean;
};

/** One queue matters: getMessages/markAsRead also select the SDK's active ticket. */
export class SupportChat {
  private state: SupportChatState = {
    tickets: [],
    count: 0,
    ticketId: null,
    view: "tickets",
    messages: [],
    ticketStatus: "new",
    loading: true,
    sending: false,
    error: null,
    draft: "",
    uncertain: false,
    recoverySent: false,
  };
  private listeners = new Set<() => void>();
  private pending: Promise<unknown> = Promise.resolve();
  private drafts = new Map<string, string>();
  private selection = 0;
  private ticketLimit = 20;
  // Only fetched messages advance this cursor. A sent-message acknowledgement
  // can arrive after a staff reply we have not fetched yet.
  private messageCursor: string | undefined;
  private failedSend: {
    text: string;
    at: number;
    ticketId: string | null;
    known: Set<string>;
  } | null = null;

  constructor(
    private api: SupportApi,
    private isCurrent: () => boolean,
  ) {}

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private update(next: Partial<SupportChatState>) {
    if (!this.isCurrent()) return;
    this.state = { ...this.state, ...next };
    for (const listener of this.listeners) listener();
  }
  private enqueue(work: () => Promise<void>) {
    const result = this.pending.then(async () => {
      if (this.isCurrent()) await work();
    });
    this.pending = result.catch(() => {});
    return result;
  }
  setDraft = (draft: string) => {
    this.drafts.set(this.state.ticketId ?? "new", draft);
    this.update({ draft });
  };
  select = (ticket: SupportTicket | null) => {
    if (this.state.sending || this.state.uncertain) return;
    this.selection++;
    this.messageCursor = undefined;
    this.update({
      view: "conversation",
      ticketId: ticket?.id ?? null,
      ticketStatus: ticket?.status ?? "new",
      messages: [],
      error: null,
      loading: Boolean(ticket),
      draft: this.drafts.get(ticket?.id ?? "new") ?? "",
    });
  };
  showTickets = () => {
    if (this.state.sending || this.state.uncertain) return;
    this.selection++;
    this.update({ view: "tickets", error: null, loading: false });
  };
  showRecovery = () => {
    this.selection++;
    this.update({ view: "recover", error: null, recoverySent: false });
  };
  loadMore = async () => {
    this.ticketLimit += 20;
    await this.refresh(true);
  };

  private async messages(ticketId: string, after?: string) {
    const messages: SupportMessage[] = [];
    let status = "open";
    let cursor = after;
    while (this.isCurrent()) {
      const result = await this.api.getMessages(ticketId, cursor);
      if (!result) throw new Error("Support unavailable");
      messages.push(
        ...result.messages.filter((message) => !message.is_private),
      );
      status = result.ticket_status;
      const next = result.messages.at(-1)?.created_at;
      if (!result.has_more) {
        cursor = next ?? cursor;
        break;
      }
      if (!next || next === cursor)
        throw new Error("Messages could not be loaded completely");
      cursor = next;
    }
    return { messages, status, cursor };
  }

  refresh = (read = false) => {
    const selection = this.selection;
    return this.enqueue(async () => {
      if (selection !== this.selection || this.state.sending) return;
      try {
        const tickets = await this.api.getTickets({ limit: this.ticketLimit });
        if (!tickets) throw new Error("Support unavailable");
        if (!this.isCurrent() || selection !== this.selection) return;
        this.update({ tickets: tickets.results, count: tickets.count });
        if (this.failedSend) await this.checkDelivery(tickets.results);
        if (this.state.view === "conversation" && this.state.ticketId) {
          const { ticketId, messages: previous } = this.state;
          const result = await this.messages(ticketId, this.messageCursor);
          if (!this.isCurrent() || selection !== this.selection) return;
          this.messageCursor = result.cursor;
          const byId = new Map(
            [...previous, ...result.messages].map((m) => [m.id, m]),
          );
          this.update({
            messages: [...byId.values()].sort((a, b) =>
              a.created_at.localeCompare(b.created_at),
            ),
            ticketStatus: result.status,
            loading: false,
          });
          if (read && !this.state.uncertain && this.isCurrent()) {
            await this.api.markAsRead(ticketId);
            this.update({
              tickets: this.state.tickets.map((t) =>
                t.id === ticketId ? { ...t, unread_count: 0 } : t,
              ),
            });
          }
        }
        this.update({
          loading: false,
          ...(this.state.uncertain ? {} : { error: null }),
        });
      } catch {
        if (selection !== this.selection) return;
        this.update({
          loading: false,
          error: this.state.uncertain
            ? "Delivery is still unconfirmed. Your draft is safe. Check again before resending."
            : "Couldn't refresh your conversations. Try again in a moment.",
        });
      }
    });
  };

  private async checkDelivery(tickets: SupportTicket[]) {
    const attempt = this.failedSend;
    if (!attempt) return;
    const candidates = attempt.ticketId
      ? [attempt.ticketId]
      : tickets
          .filter((t) => Date.parse(t.created_at) >= attempt.at - 1000)
          .map((t) => t.id);
    for (const ticketId of candidates) {
      const result = await this.messages(ticketId);
      const match = result.messages.find(
        (m) =>
          m.author_type === "customer" &&
          !attempt.known.has(m.id) &&
          m.content.trim() === attempt.text &&
          Date.parse(m.created_at) >= attempt.at - 1000,
      );
      if (!match || !this.isCurrent()) continue;
      this.failedSend = null;
      this.messageCursor = result.cursor;
      this.drafts.delete(attempt.ticketId ?? "new");
      this.update({
        ticketId,
        messages: result.messages,
        ticketStatus: result.status,
        draft: "",
        uncertain: false,
        error: null,
      });
      return;
    }
  }

  /** An explicit second send is offered only after the user checks the history. */
  allowResend = () => {
    this.failedSend = null;
    this.update({ uncertain: false, error: null });
  };

  send = (traits: { name: string; email: string }) => {
    const { draft, ticketId, messages, ticketStatus } = this.state;
    const text = draft.trim();
    if (
      !text ||
      this.state.sending ||
      this.state.uncertain ||
      ticketStatus === "resolved"
    )
      return Promise.resolve();
    this.update({ sending: true, error: null });
    return this.enqueue(async () => {
      let attempted = false;
      const at = Date.now();
      try {
        // Select the destination immediately before sending. No polling or
        // other ticket operation can interleave with this pair of SDK calls.
        if (ticketId) {
          const result = await this.api.getMessages(ticketId);
          if (!result) throw new Error("Support unavailable");
          if (result.ticket_status === "resolved") {
            this.update({
              ticketStatus: "resolved",
              error:
                "This conversation is resolved. Start a new one to follow up.",
            });
            return;
          }
        }
        if (!this.isCurrent()) return;
        // The vendor may still be completing its initial ticket restoration.
        // Never send if that changed the active ticket during our lookup.
        if (ticketId && this.api.getCurrentTicketId() !== ticketId)
          throw new Error("The active conversation changed");
        attempted = true;
        const result = await this.api.sendMessage(text, traits, !ticketId);
        if (!result) throw new Error("Support unavailable");
        if (!this.isCurrent()) return;
        this.drafts.delete(ticketId ?? "new");
        this.update({
          ticketId: result.ticket_id,
          ticketStatus: result.ticket_status,
          draft: "",
          messages: [
            ...this.state.messages,
            {
              id: result.message_id,
              content: text,
              author_type: "customer",
              author_name: traits.name,
              created_at: result.created_at,
              is_private: false,
            },
          ],
        });
      } catch {
        if (attempted)
          this.failedSend = {
            text,
            at,
            ticketId,
            known: new Set(messages.map((m) => m.id)),
          };
        this.update({
          uncertain: attempted,
          error: attempted
            ? "We couldn't confirm delivery. Your draft is saved here. Check for your message before sending it again."
            : "Couldn't connect to this conversation. Your draft is still here.",
        });
      } finally {
        this.update({ sending: false });
      }
    });
  };

  recover = (email: string) => {
    if (this.state.sending) return Promise.resolve();
    this.update({ sending: true, error: null });
    return this.enqueue(async () => {
      try {
        if (!(await this.api.requestRestoreLink(email.trim())))
          throw new Error("Support unavailable");
        this.update({ recoverySent: true });
      } catch {
        this.update({
          error:
            "Couldn't send the recovery link. Wait a moment and try again.",
        });
      } finally {
        this.update({ sending: false });
      }
    });
  };
}
