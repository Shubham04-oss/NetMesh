// Static mock data for the workspace, shaped like the real data will be.
// ponytail: everything here is fixture data; replace with API/agent data once those exist.
import type { AgentEvent, Effort } from "@netmesh/shared";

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
  /** File or folder the step looks at (absolute), and when it started; set on real agent turns. */
  path?: string;
  at?: number;
  /** A change the user was asked about: true once approved, false once declined. */
  approved?: boolean;
};
/** A change waiting for the user's approval; `id` is the ask it belongs to. */
export type Approval = Omit<Extract<AgentEvent, { type: "approval" }>, "type">;

export type ReplyBlock = { text: string; bullet?: boolean };

export type Phase =
  | "idle" | "thinking" | "tools" | "streaming" | "stopped" | "error" | "done";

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
  /** When the current run started (real agent turns). */
  started?: number;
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
  error?: { title: string; body: string; app: string };
  /** Label of the "worked for" chip on real agent turns. */
  chip?: string;
  /** The question this turn answers, kept so a real agent turn can be retried. */
  prompt?: string;
  /** Local agent only: how full the context window was after this turn, in tokens. */
  context?: { used: number; max: number };
  /** Local agent only: prompts the user might send next, offered under the last finished reply. */
  suggestions?: string[];
  /** Local agent only: the reply's saved id, where New Chat from Here branches from. */
  messageId?: string;
  /** Local agent with "ask" access: changes waiting for the user, oldest first. */
  waiting?: Approval[];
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
  /** A branch not sent yet: its first message forks this saved chat at this reply. */
  fork?: { sessionId: string; at: string };
  /** A branch: the title of the chat it was made from. */
  branchedFrom?: string;
};

export const agents: Agent[] = [
  { id: "atlas", name: "Atlas", kind: "cloud", status: "Working on Acme renewal" },
  { id: "workspace-reader", name: "Workspace reader", kind: "local", status: "Idle" },
];

const ACME_REPLY: ReplyBlock[] = [
  { text: "Here’s where it stands:" },
  { text: "Dana wants a two-year term and asked about a discount for it.", bullet: true },
  { text: "Legal signed off on the new terms on Tuesday.", bullet: true },
  { text: "Still open: the start date. Dana hasn’t confirmed it.", bullet: true },
  { text: "I drafted a reply. Nothing goes out until you say yes." },
];

// Tool calls shown in the sample chats.
const sampleSteps: ToolStep[] = [
  { id: "t-mem", icon: "memory", runLabel: "Checking what I know about Acme", doneLabel: "Checked what I know about Acme", meta: "2 notes" },
  { id: "t-gmail", icon: "gmail", runLabel: "Reading your Gmail threads with Dana", doneLabel: "Read 2 Gmail threads with Dana", failLabel: "Couldn’t reach Gmail" },
  { id: "t-sandbox", icon: "terminal", runLabel: "Comparing the renewal sheet in the sandbox", doneLabel: "Compared the renewal sheet in the sandbox" },
];

const allDone: StepStatus[] = ["done", "done", "done"];

export const conversations: Conversation[] = [
  {
    id: "c1", title: "Acme renewal", group: "Today", agentId: "atlas",
    preview: "Draft reply to Dana is waiting for you", updated: "2m",
    messages: [
      { id: "m1", role: "user", text: "Where are we with the Acme renewal? Draft a short reply to Dana." },
      { id: "m2", role: "assistant", phase: "done", summary: "Read 2 Gmail threads and the renewal sheet", reply: ACME_REPLY },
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
        id: "m2", role: "assistant", phase: "stopped", live: true, steps: sampleSteps, stepStatus: allDone, open: false, words: 17, chip: "Worked for 5s · 3 steps",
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
        id: "m2", role: "assistant", phase: "error", steps: sampleSteps, stepStatus: ["done", "fail", "wait"],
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

// Starters for an agent that reads one folder.
export const suggestions = ["What’s in this folder?", "Summarize the README", "Find anything marked TODO"];
