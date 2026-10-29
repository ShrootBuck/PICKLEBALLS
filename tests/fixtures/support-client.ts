"use client";

import { useSyncExternalStore } from "react";
import type {
  SupportApi,
  SupportMessage,
  SupportTicket,
} from "@/lib/support-chat";

const when = (minutes: number) =>
  new Date(Date.now() - minutes * 60_000).toISOString();
const message = (
  id: string,
  content: string,
  author_type: SupportMessage["author_type"],
  minutes: number,
): SupportMessage => ({
  id,
  content,
  author_type,
  author_name: author_type === "human" ? "Zayd" : "You",
  created_at: when(minutes),
  is_private: false,
});
let version = 0;
let current = "proof-question";
const listeners = new Set<() => void>();
let status: "loading" | "ready" | "unavailable" = "loading";
const first = [
  message(
    "question",
    "Can I add a video to my proof, or does it need to be a photo?",
    "customer",
    12,
  ),
  message(
    "answer",
    "Both work! Add your video when you submit proof. You can leave the page while it finishes processing.",
    "human",
    8,
  ),
  message(
    "follow-up",
    "And if anything gets stuck, send me a message here. Happy to help.",
    "human",
    7,
  ),
];
const fixture = {
  calls: [] as { method: string; ticketId?: string; text?: string }[],
  failSend: false,
  commitThenFail: false,
  delaySend: 0,
  messages: {
    "proof-question": first,
    "resolved-question": [
      message(
        "resolved-message",
        "Thanks, that sorted it out!",
        "customer",
        1440,
      ),
    ],
  } as Record<string, SupportMessage[]>,
  tickets: [
    {
      id: "proof-question",
      status: "open",
      last_message: first.at(-1)?.content,
      last_message_at: when(7),
      created_at: when(12),
      message_count: 3,
      unread_count: 2,
    },
    {
      id: "resolved-question",
      status: "resolved",
      last_message: "Thanks, that sorted it out!",
      last_message_at: when(1440),
      created_at: when(1450),
      message_count: 1,
      unread_count: 0,
    },
  ] as SupportTicket[],
  setUnavailable(value: boolean) {
    status = value ? "unavailable" : "ready";
    for (const listener of listeners) listener();
  },
  addReply(text: string) {
    fixture.messages["proof-question"].push(
      message(crypto.randomUUID(), text, "human", 0),
    );
    fixture.tickets[0].unread_count =
      (fixture.tickets[0].unread_count ?? 0) + 1;
  },
};
if (typeof window !== "undefined")
  Object.assign(window, { supportFixture: fixture });
export const supportSessionVersion = () => version;
const openListeners = new Set<() => void>();
export const onSupportOpen = (listener: () => void) => {
  openListeners.add(listener);
  return () => {
    openListeners.delete(listener);
  };
};
export const openSupportChat = () => {
  for (const listener of openListeners) listener();
};
export const activateSupportWidget = (
  _userId?: string,
  _hash?: string | null,
) => {
  version++;
  status = "ready";
  for (const listener of listeners) listener();
  return () => {
    version++;
    status = "loading";
    for (const listener of listeners) listener();
  };
};
export const useSupportStatus = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => status,
    () => "loading" as const,
  );
const api: SupportApi = {
  getCurrentTicketId: () => current,
  async getTickets({ limit = 20, offset = 0 } = {}) {
    fixture.calls.push({ method: "tickets" });
    return {
      count: fixture.tickets.length,
      results: structuredClone(fixture.tickets.slice(offset, offset + limit)),
    };
  },
  async getMessages(ticketId = current, after) {
    current = ticketId;
    fixture.calls.push({ method: "messages", ticketId });
    const messages =
      fixture.messages[ticketId]?.filter(
        (m) => !after || m.created_at > after,
      ) ?? [];
    return {
      ticket_id: ticketId,
      ticket_status:
        fixture.tickets.find((t) => t.id === ticketId)?.status ?? "open",
      messages: structuredClone(messages.slice(0, 50)),
      has_more: messages.length > 50,
      unread_count: 0,
    };
  },
  async markAsRead(ticketId = current) {
    current = ticketId;
    fixture.calls.push({ method: "read", ticketId });
    const ticket = fixture.tickets.find((t) => t.id === ticketId);
    if (ticket) ticket.unread_count = 0;
    return { success: true, unread_count: 0 };
  },
  async sendMessage(text, traits, newTicket) {
    const ticketId = newTicket ? crypto.randomUUID() : current;
    fixture.calls.push({ method: "send", ticketId, text });
    if (fixture.delaySend)
      await new Promise((resolve) => setTimeout(resolve, fixture.delaySend));
    if (fixture.failSend) {
      fixture.failSend = false;
      throw new Error("Offline");
    }
    const sent = message(crypto.randomUUID(), text, "customer", 0);
    sent.author_name = traits?.name;
    fixture.messages[ticketId] ??= [];
    fixture.messages[ticketId].push(sent);
    if (newTicket)
      fixture.tickets.unshift({
        id: ticketId,
        status: "open",
        last_message: text,
        last_message_at: sent.created_at,
        created_at: sent.created_at,
        message_count: 1,
        unread_count: 0,
      });
    current = ticketId;
    if (fixture.commitThenFail) {
      fixture.commitThenFail = false;
      throw new Error("Response lost");
    }
    return {
      ticket_id: ticketId,
      message_id: sent.id,
      created_at: sent.created_at,
      ticket_status: "open",
      unread_count: 0,
    };
  },
  async requestRestoreLink(email) {
    fixture.calls.push({ method: "recover", text: email });
    return { ok: true };
  },
};
export const getSupportApi = () => api;
