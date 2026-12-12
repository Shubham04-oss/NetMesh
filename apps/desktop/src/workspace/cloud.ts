// Client for Atlas, the cloud agent on the Oryxa API: POST /agents/atlas/chat streams AgentEvent lines.
import type { AgentEvent, CloudChatRequest } from "@netmesh/shared";
import { BASE_URL } from "../features/auth/api";
import type { Message } from "./mock";

/** The conversation as the model sees it: user text and the text of finished assistant replies. */
export function toCloudMessages(messages: Message[]): CloudChatRequest["messages"] {
  return messages.flatMap((m): CloudChatRequest["messages"] => {
    if (m.role === "user") return [{ role: "user", content: m.text }];
    const text = (m.reply ?? []).map((b) => (b.bullet ? `- ${b.text}` : b.text)).join("\n");
    return text ? [{ role: "assistant", content: text }] : [];
  });
}

/** Streams Atlas's reply to `onEvent`. Returns a cancel function. */
export function askAtlas(messages: CloudChatRequest["messages"], token: string, onEvent: (e: AgentEvent) => void, fetchImpl = fetch): () => void {
  const id = crypto.randomUUID();
  const ctl = new AbortController();
  const fail = (message: string) => onEvent({ id, type: "error", message });
  (async () => {
    const res = await fetchImpl(`${BASE_URL}/agents/atlas/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ id, messages } satisfies CloudChatRequest),
      signal: ctl.signal,
    });
    if (!res.ok || !res.body) return fail(res.status === 401 ? "Your session ended. Sign in again." : "Atlas is unavailable right now. Try again.");
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      for (let nl = buf.indexOf("\n"); nl >= 0; nl = buf.indexOf("\n")) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        if (line.trim()) onEvent(JSON.parse(line) as AgentEvent);
      }
    }
  })().catch(() => { if (!ctl.signal.aborted) fail("Couldn’t reach Atlas. Check your connection and try again."); });
  return () => ctl.abort();
}
