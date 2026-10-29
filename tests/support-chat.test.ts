import { expect, test } from "bun:test";
import {
  type SupportApi,
  SupportChat,
  type SupportMessage,
  type SupportTicket,
} from "@/lib/support-chat";

function fixture() {
  let current = "other";
  let active = true;
  let failAfterCommit = false;
  let pause: Promise<void> | undefined;
  const sends: string[] = [];
  const reads: string[] = [];
  const now = () => new Date().toISOString();
  const ticket = (id: string): SupportTicket => ({
    id,
    status: "open",
    message_count: 0,
    created_at: now(),
  });
  const tickets = [ticket("a"), ticket("b")];
  const messages: Record<string, SupportMessage[]> = { a: [], b: [] };
  const api: SupportApi = {
    getCurrentTicketId: () => current,
    getTickets: async () => ({ count: tickets.length, results: tickets }),
    async getMessages(id = current, after) {
      current = id;
      if (pause) await pause;
      const result = messages[id].filter((m) => !after || m.created_at > after);
      return {
        ticket_id: id,
        ticket_status: tickets.find((t) => t.id === id)?.status ?? "new",
        messages: result.slice(0, 2),
        has_more: result.length > 2,
        unread_count: 0,
      };
    },
    async markAsRead(id = current) {
      current = id;
      reads.push(id);
      return { success: true, unread_count: 0 };
    },
    async sendMessage(text, _traits, fresh) {
      if (fresh) {
        current = "new";
        tickets.unshift(ticket(current));
        messages[current] = [];
      }
      sends.push(current);
      const sent: SupportMessage = {
        id: `sent-${sends.length}`,
        content: text,
        author_type: "customer",
        is_private: false,
        created_at: now(),
      };
      messages[current].push(sent);
      if (failAfterCommit) throw new Error("Connection lost after commit");
      return {
        ticket_id: current,
        message_id: sent.id,
        ticket_status: "open",
        unread_count: 0,
        created_at: sent.created_at,
      };
    },
    requestRestoreLink: async () => ({ ok: true }),
  };
  return {
    chat: new SupportChat(api, () => active),
    api,
    tickets,
    messages,
    sends,
    reads,
    restoreTicket: (id: string) => {
      current = id;
    },
    deactivate: () => {
      active = false;
    },
    loseResponse: () => {
      failAfterCommit = true;
    },
    hold: () => {
      let release!: () => void;
      pause = new Promise<void>((resolve) => {
        release = resolve;
      });
      return release;
    },
  };
}
const traits = { name: "Test", email: "test@example.invalid" };

test("ticket selection and send stay together; repeated clicks cannot double-send", async () => {
  const f = fixture();
  f.chat.select(f.tickets[0]);
  f.chat.setDraft("Reply to A");
  const release = f.hold();
  const first = f.chat.send(traits);
  f.chat.select(f.tickets[1]);
  const second = f.chat.send(traits);
  const poll = f.chat.refresh(true);
  release();
  await Promise.all([first, second, poll]);
  expect(f.sends).toEqual(["a"]);
  expect(f.chat.getSnapshot().draft).toBe("");
});

test("an account change during ticket lookup cancels the pending send", async () => {
  const f = fixture();
  f.chat.select(f.tickets[0]);
  f.chat.setDraft("Private draft");
  const release = f.hold();
  const send = f.chat.send(traits);
  await Promise.resolve();
  f.deactivate();
  release();
  await send;
  expect(f.sends).toEqual([]);
});

test("late SDK ticket restoration cannot redirect a pending reply", async () => {
  const f = fixture();
  f.chat.select(f.tickets[0]);
  f.chat.setDraft("Only for A");
  const release = f.hold();
  const send = f.chat.send(traits);
  await Promise.resolve();
  f.restoreTicket("b");
  release();
  await send;
  expect(f.sends).toEqual([]);
  expect(f.chat.getSnapshot()).toMatchObject({
    draft: "Only for A",
    uncertain: false,
  });
});

test("a send acknowledgement does not skip a staff reply that arrived just before it", async () => {
  const f = fixture();
  f.chat.select(f.tickets[0]);
  await f.chat.refresh();
  const sendMessage = f.api.sendMessage;
  f.api.sendMessage = async (...args) => {
    f.messages.a.push({
      id: "staff-during-send",
      content: "One more detail",
      author_type: "human",
      is_private: false,
      created_at: new Date(Date.now() - 1000).toISOString(),
    });
    return sendMessage(...args);
  };
  f.chat.setDraft("Thanks");
  await f.chat.send(traits);
  await f.chat.refresh();
  expect(f.chat.getSnapshot().messages.map((m) => m.id)).toEqual([
    "staff-during-send",
    "sent-1",
  ]);
});

test("pagination includes all public messages and hidden refreshes do not mark replies read", async () => {
  const f = fixture();
  f.messages.a = [0, 1, 2, 3, 4].map((n) => ({
    id: String(n),
    content: `message ${n}`,
    author_type: "human",
    created_at: new Date(n * 1000).toISOString(),
    is_private: n === 2,
  }));
  f.chat.select(f.tickets[0]);
  await f.chat.refresh(false);
  expect(f.chat.getSnapshot().messages.map((m) => m.id)).toEqual([
    "0",
    "1",
    "3",
    "4",
  ]);
  expect(f.reads).toEqual([]);
  await f.chat.refresh(true);
  expect(f.reads).toEqual(["a"]);
  expect(f.chat.getSnapshot().messages).toHaveLength(4);
});

test("a lost send response keeps the draft, then reconciles without sending a duplicate", async () => {
  const f = fixture();
  f.chat.select(null);
  f.chat.setDraft("A new question");
  f.loseResponse();
  await f.chat.send(traits);
  expect(f.chat.getSnapshot()).toMatchObject({
    draft: "A new question",
    uncertain: true,
  });
  await f.chat.send(traits);
  expect(f.sends).toEqual(["new"]);
  await f.chat.refresh(true);
  expect(f.chat.getSnapshot()).toMatchObject({
    draft: "",
    uncertain: false,
    ticketId: "new",
  });
  expect(f.sends).toEqual(["new"]);
});

test("resolved conversations cannot receive a stale reply; drafts survive changing views", async () => {
  const f = fixture();
  f.chat.select(f.tickets[0]);
  f.chat.setDraft("Keep this draft");
  f.chat.showTickets();
  f.chat.select(f.tickets[1]);
  f.chat.setDraft("Another draft");
  f.chat.select(f.tickets[0]);
  expect(f.chat.getSnapshot().draft).toBe("Keep this draft");
  f.tickets[0].status = "resolved";
  await f.chat.send(traits);
  expect(f.sends).toEqual([]);
  expect(f.chat.getSnapshot().ticketStatus).toBe("resolved");
});
