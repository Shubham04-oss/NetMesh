import { describe, expect, it } from "vitest";
import { branchChat, canBranch } from "./branch";
import type { AssistantMessage, Conversation } from "./mock";

const reply = (id: string, x: Partial<AssistantMessage> = {}): AssistantMessage =>
  ({ id, role: "assistant", phase: "done", messageId: `uuid-${id}`, reply: [], ...x });
const chat: Conversation = {
  id: "s1", sessionId: "s1", title: "Readme", group: "Earlier", agentId: "workspace-reader", preview: "", updated: "2h", cwd: "/w",
  model: "haiku", effort: "low",
  messages: [
    { id: "u1", role: "user", text: "What is here?" },
    reply("a1", { steps: [{ id: "t1", icon: "terminal", runLabel: "Reading a.md", doneLabel: "Read a.md", path: "/w/a.md", at: 5 }], stepStatus: ["done"] }),
    { id: "u2", role: "user", text: "And now?" },
    reply("a2"),
  ],
};

describe("New Chat from Here", () => {
  it("opens a branch with the messages up to the reply, forked from it on first send", () => {
    const b = branchChat(chat, chat.messages[1] as AssistantMessage, 42);
    expect(b).toMatchObject({
      id: "c42", title: "Readme (branch)", branchedFrom: "Readme", agentId: "workspace-reader", cwd: "/w", model: "haiku", effort: "low",
      fork: { sessionId: "s1", at: "uuid-a1" },
    });
    expect(b.sessionId).toBeUndefined(); // nothing saved until the first send
    expect(b.messages.map((m) => m.id)).toEqual(["u1", "a1"]);
    expect(b.messages[1]).toMatchObject({ steps: [{ id: "t1", path: "/w/a.md" }] });
    expect((b.messages[1] as AssistantMessage).steps![0]).not.toHaveProperty("at"); // not listed again in the activity panel
  });

  it("only branches from finished replies Claude Code saved", () => {
    expect(canBranch(chat, chat.messages[3] as AssistantMessage)).toBe(true);
    expect(canBranch(chat, reply("a3", { phase: "streaming" }))).toBe(false);
    expect(canBranch(chat, reply("a3", { messageId: undefined }))).toBe(false);
    // Atlas chats and unsent branches have no saved session.
    expect(canBranch({ ...chat, sessionId: undefined }, chat.messages[3] as AssistantMessage)).toBe(false);
  });
});
