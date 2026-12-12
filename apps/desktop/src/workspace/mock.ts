// Static mock data for the workspace, shaped like the real data will be.
// ponytail: everything here is fixture data; replace with API/agent data once those exist.
import type { Effort } from "@netmesh/shared";

export type AgentKind = "cloud" | "local";
export type Agent = { id: string; name: string; kind: AgentKind; status: string };

export type StepIcon = "memory" | "gmail" | "terminal";
export type StepStatus = "wait" | "run" | "done" | "fail";
/** A tool call the agent makes during a turn. */
export type ToolStep = {
  id: string;
  icon: StepIcon;
  runLabel: string;
  doneLabel: string;
  failLabel?: string;
  meta?: string;
  /** Terminal output, shown line by line while the step runs. */
  term?: string[];
};

/** Something that leaves the workspace only after the user says yes. */
export type Approval = {
  id: string;
  title: string;
  app: string;
  /** Recipient name and address. */
  recipient: string;
  to: string;
  body: string;
  /** How the activity panel lists it under "Needs you". */
  needsTitle: string;
  needsMeta: string;
};

export type ReplyBlock = { text: string; bullet?: boolean };

export type Phase =
  | "idle" | "thinking" | "tools" | "streaming" | "approval" | "sent" | "undone" | "stopped" | "error" | "done";

export type UserMessage = { id: string; role: "user"; text: string };
export type AssistantMessage = {
  id: string;
  role: "assistant";
  phase: Phase;
  /** One-line summary of tool calls in finished turns ("Read 2 Gmail threads…"). */
  summary?: string;
  /** In-progress line shown while the agent works ("Matching payments…"). */
  working?: string;
  steps?: ToolStep[];
  stepStatus?: StepStatus[];
  /** Terminal lines shown for the last step. */
  term?: number;
  /** Words of the reply shown so far (streaming). Undefined = all. */
  words?: number;
  /** Whether the step log is expanded after the turn finished. */
  open?: boolean;
  /** Played live (word by word) instead of loaded from history. */
  live?: boolean;
  reply?: ReplyBlock[];
  /** Reply text received so far; `reply` is parsed from it as it streams. */
  raw?: string;
  afterReply?: string;
  approval?: Approval;
  error?: { title: string; body: string; app: string };
  /** Approval UI state. */
  sending?: boolean;
  undoLeft?: number;
  /** Label of the "worked for" chip on real agent turns. */
  chip?: string;
  /** The question this turn answers, kept so a real agent turn can be retried. */
  prompt?: string;
};
export type Message = UserMessage | AssistantMessage;

export type Conversation = {
  id: string;
  title: string;
  group: "Today" | "Earlier";
  agentId: string;
  preview: string;
  updated: string;
  messages: Message[];
  /** Folder a local agent works in, and its session to continue. */
  cwd?: string;
  sessionId?: string;
  /** Model and effort this chat asks with; unset means the defaults in settings. */
  model?: string;
  effort?: Effort;
};

export type Activity = { icon: "mail" | "file" | "memory" | "term"; title: string; meta: string; time: string };
export type Tool = { id: string; name: string; note: string; icon: "term" | "memory" | "search" | "web"; on: boolean };
export type AppConn = { id: "gmail" | "drive" | "slack"; name: string; connected: boolean };
export type FileEntry = { path: string; meta: string };

export const agents: Agent[] = [
  { id: "atlas", name: "Atlas", kind: "cloud", status: "Working on Acme renewal" },
  { id: "workspace-reader", name: "Workspace reader", kind: "local", status: "Idle" },
];

export const DANA: Approval = {
  id: "ap-dana",
  title: "Reply to Dana",
  app: "Gmail draft",
  recipient: "Dana",
  to: "dana@acme.com",
  body: "Hi Dana, thanks for the note. A two-year term works for us, and legal has approved the updated terms. Could you confirm the start date you have in mind? Then I’ll send the final paperwork.",
  needsTitle: "Send the reply to Dana",
  needsMeta: "Gmail · drafted by Atlas · 2m ago",
};

const ACME_REPLY: ReplyBlock[] = [
  { text: "Here’s where it stands:" },
  { text: "Dana wants a two-year term and asked about a discount for it.", bullet: true },
  { text: "Legal signed off on the new terms on Tuesday.", bullet: true },
  { text: "Still open: the start date. Dana hasn’t confirmed it.", bullet: true },
  { text: "I drafted a reply. Nothing goes out until you say yes." },
];

/** The scripted turn every new message plays: think, three tool calls, stream, ask for the OK. */
export const scriptedTurn = {
  steps: [
    { id: "t-mem", icon: "memory", runLabel: "Checking what I know about Acme", doneLabel: "Checked what I know about Acme", meta: "2 notes" },
    { id: "t-gmail", icon: "gmail", runLabel: "Reading your Gmail threads with Dana", doneLabel: "Read 2 Gmail threads with Dana", failLabel: "Couldn’t reach Gmail" },
    {
      id: "t-sandbox", icon: "terminal", runLabel: "Comparing the renewal sheet in the sandbox", doneLabel: "Compared the renewal sheet in the sandbox",
      term: ["$ python compare.py renewal.xlsx", "Reading 3 sheets", "Term: 2 years, discount asked", "Done in 1.4s"],
    },
  ] satisfies ToolStep[],
  reply: ACME_REPLY,
  approval: DANA,
  chipLabel: "Worked for 5s · 3 steps",
};

const allDone: StepStatus[] = ["done", "done", "done"];

export const conversations: Conversation[] = [
  {
    id: "c1", title: "Acme renewal", group: "Today", agentId: "atlas",
    preview: "Draft reply to Dana is waiting for you", updated: "2m",
    messages: [
      { id: "m1", role: "user", text: "Where are we with the Acme renewal? Draft a short reply to Dana." },
      { id: "m2", role: "assistant", phase: "approval", summary: "Read 2 Gmail threads and the renewal sheet", reply: ACME_REPLY, approval: DANA },
      { id: "m3", role: "user", text: "Also check whether last quarter’s invoice was paid." },
      { id: "m4", role: "assistant", phase: "tools", working: "Matching payments to invoices in the sandbox" },
    ],
  },
  {
    id: "c2", title: "Q4 board update", group: "Today", agentId: "atlas",
    preview: "Outline with revenue, hiring and the roadmap", updated: "1h",
    messages: [
      { id: "m1", role: "user", text: "Draft an outline for the Q4 board update." },
      {
        id: "m2", role: "assistant", phase: "stopped", live: true, steps: scriptedTurn.steps, stepStatus: allDone, term: 4, open: false, words: 17,
        reply: ACME_REPLY,
      },
    ],
  },
  {
    id: "c3", title: "Hiring plan for design", group: "Today", agentId: "atlas",
    preview: "Two senior designers, one in Lisbon", updated: "4h",
    messages: [
      { id: "m1", role: "user", text: "Catch me up on the design candidates in my inbox." },
      {
        id: "m2", role: "assistant", phase: "error", steps: scriptedTurn.steps, stepStatus: ["done", "fail", "wait"],
        error: {
          title: "Gmail didn’t respond.", app: "Gmail",
          body: "I couldn’t read Dana’s threads, so I stopped before drafting anything. Try again, or reconnect Gmail if it keeps happening.",
        },
      },
    ],
  },
  {
    id: "c4", title: "Compare hosting quotes", group: "Earlier", agentId: "atlas",
    preview: "Hetzner is cheapest for the same specs", updated: "Mon",
    messages: [
      { id: "m1", role: "user", text: "Compare the hosting quotes from Hetzner and OVHcloud." },
      { id: "m2", role: "assistant", phase: "done", summary: "Read 2 quotes in Google Drive", reply: [{ text: "Hetzner is cheapest for the same specs." }] },
    ],
  },
  {
    id: "c5", title: "Notes from the Lisbon trip", group: "Earlier", agentId: "atlas",
    preview: "Dinner with the Acme team, follow up on the pilot", updated: "Sun",
    messages: [
      { id: "m1", role: "user", text: "Summarise my notes from the Lisbon trip." },
      { id: "m2", role: "assistant", phase: "done", reply: [{ text: "Dinner with the Acme team, follow up on the pilot." }] },
    ],
  },
  {
    id: "c6", title: "Tax documents checklist", group: "Earlier", agentId: "atlas",
    preview: "Still missing the Q3 invoice from Northwind", updated: "Nov 28",
    messages: [
      { id: "m1", role: "user", text: "What’s still missing for my taxes?" },
      { id: "m2", role: "assistant", phase: "done", reply: [{ text: "Still missing the Q3 invoice from Northwind." }] },
    ],
  },
];

export const activity: Activity[] = [
  { icon: "mail", title: "Drafted a reply to Dana", meta: "Gmail · waiting for you", time: "2m" },
  { icon: "file", title: "Read the renewal sheet", meta: "Google Drive", time: "3m" },
  { icon: "memory", title: "Remembered a preference", meta: "You like short replies", time: "1h" },
  { icon: "term", title: "Saved acme-notes.md", meta: "Atlas’s home · workspace", time: "1h" },
];

export const sandboxRun = {
  title: "Running in the sandbox",
  elapsed: "0:42",
  command: "python reconcile.py",
  output: ["Reading invoices.csv", "Matching payments to invoices"],
  progress: 64,
};

export const tools: Tool[] = [
  { id: "sandbox", name: "Sandbox", note: "Runs code and commands", icon: "term", on: true },
  { id: "memory", name: "Memory", note: "Remembers and recalls", icon: "memory", on: true },
  { id: "docs", name: "Document search", note: "Searches your files", icon: "search", on: true },
  { id: "web", name: "Web", note: "Reads public pages", icon: "web", on: false },
];

export const apps: AppConn[] = [
  { id: "gmail", name: "Gmail", connected: true },
  { id: "drive", name: "Google Drive", connected: true },
  { id: "slack", name: "Slack", connected: false },
];

export const files: FileEntry[] = [
  { path: "AGENT.md", meta: "Who Atlas is and how it works" },
  { path: "MEMORY.md", meta: "What Atlas remembers about you" },
  { path: "workspace/acme-notes.md", meta: "In Atlas’s workspace" },
  { path: "workspace/board-outline.md", meta: "In Atlas’s workspace" },
];

/** Files as the search dialog lists them. */
export const searchFiles: FileEntry[] = [
  { path: "workspace/acme-notes.md", meta: "Atlas’s home · edited 2m ago" },
  { path: "workspace/invoices.csv", meta: "Atlas’s home · 214 rows" },
  { path: "MEMORY.md", meta: "What Atlas remembers · 12 notes" },
  { path: "AGENT.md", meta: "Who Atlas is and how it works" },
];

// Starters for an agent that reads one folder.
export const suggestions = ["What’s in this folder?", "Summarize the README", "Find anything marked TODO"];
