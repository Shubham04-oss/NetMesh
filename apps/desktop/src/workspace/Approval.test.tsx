import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { AssistantMessage } from "./mock";
import { AssistantTurn } from "./Turn";

const act = { toggleSteps() {}, resume() {}, retry() {} };
const turn = (x: Partial<AssistantMessage>): AssistantMessage => ({
  id: "a", role: "assistant", phase: "tools", live: true, prompt: "fix it", reply: [], raw: "",
  steps: [{ id: "t1", icon: "terminal", runLabel: "Running rm -rf build", doneLabel: "Run rm -rf build" }], stepStatus: ["run"],
  waiting: [{ id: "ask1", toolId: "t1", tool: "Bash", summary: "Delete the build folder", target: "rm -rf build" }], ...x,
});
const render = (m: AssistantMessage) => renderToStaticMarkup(<AssistantTurn m={m} act={act} agentName="Atlas" />);

describe("approval card", () => {
  it("shows the change with Approve and Deny while its turn runs, labelled for VoiceOver", () => {
    const html = render(turn({}));
    expect(html).toContain('role="group"');
    expect(html).toContain('aria-labelledby="ap-t1-title"');
    expect(html).toContain("Delete the build folder");
    expect(html).toContain("rm -rf build");
    expect(html).toContain("Atlas is waiting for you. Press Return to approve or Escape to deny.");
    expect(html).toMatch(/>Approve<\/button>.*>Deny<\/button>/);
  });

  it("offers no one-key approval when Claude Code asks for that", () => {
    expect(render(turn({ waiting: [{ ...turn({}).waiting![0], defaultToNo: true }] }))).toContain("Choose Approve or Deny.");
  });

  it("is never clickable once its turn has ended, and a settled change shows its answer", () => {
    expect(render(turn({ phase: "stopped" }))).not.toContain("Approve");
    expect(render(turn({ live: false }))).not.toContain("Approve");
    const settled = render(turn({ phase: "done", waiting: undefined, open: true, stepStatus: ["fail"],
      steps: [{ ...turn({}).steps![0], approved: false }] }));
    expect(settled).not.toContain(">Approve<");
    expect(settled).toContain("Declined");
  });
});
