// What stands between the user and a first answer from the local agent, with the one step that fixes it.

export type Blocker = "install" | "signin" | "error" | "folder";

export function SetupCard({ blocker, agentName, error, onInstall, onUseKey, onChooseFolder, onCheck }: {
  blocker: Blocker;
  agentName: string;
  /** The status check's error, for "error". */
  error?: string;
  onInstall: () => void;
  onUseKey: () => void;
  onChooseFolder: () => void;
  onCheck: () => void;
}) {
  const check = <button type="button" className="btn-ghost pill-md" onClick={onCheck}>Check again</button>;
  const card = (title: string, body: React.ReactNode, actions: React.ReactNode) => (
    <section className="card ws-setup rise-sm" aria-labelledby="ws-setup-t" role="status">
      <h3 id="ws-setup-t">{title}</h3>
      <p>{body}</p>
      <div className="ws-setup-row">{actions}</div>
    </section>
  );
  switch (blocker) {
    case "install":
      return card("Install Claude Code to start",
        `${agentName} runs on Claude Code on this Mac and uses your Claude plan. Install it, sign in once, then come back here.`,
        <><button type="button" className="btn-primary pill-md" onClick={onInstall}>Get Claude Code</button>{check}</>);
    case "signin":
      return card("Sign in to Claude Code",
        <>Open Terminal, run <code>claude</code> and sign in with your Claude account. Or use an Anthropic API key instead.</>,
        <><button type="button" className="btn-primary pill-md" onClick={onCheck}>Check again</button>
          <button type="button" className="btn-ghost pill-md" onClick={onUseKey}>Use an API key</button></>);
    case "error":
      return card("Couldn’t reach Claude Code",
        `${error ?? ""} Check that Claude Code opens in Terminal, then try again.`.trim(),
        check);
    case "folder":
      return card(`Choose a folder for ${agentName}`,
        `${agentName} reads the files in this folder to answer you. It can’t change them.`,
        <button type="button" className="btn-primary pill-md" onClick={onChooseFolder}>Choose folder</button>);
  }
}
