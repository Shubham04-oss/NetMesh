// Renders an agent reply's Markdown. Text only ever reaches React as strings, so any HTML in a reply shows as text.
import { Fragment, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { openExternal } from "../lib/native/auth";
import { parseBlocks, parseInline, type Block, type Inline } from "./parseMarkdown";
import "./Markdown.css";

/** `streaming`: the reply is still arriving. `fade`: new words fade in as they mount. */
export function Markdown({ text, streaming = false, fade = false }: { text: string; streaming?: boolean; fade?: boolean }) {
  const blocks = useMemo(() => parseBlocks(text, streaming), [text, streaming]);
  return <div className="md">{renderBlocks(blocks, fade)}</div>;
}

function renderBlocks(blocks: Block[], fade: boolean): ReactNode[] {
  return blocks.map((b, i) => {
    switch (b.k) {
      case "p":
        return <p key={i}>{renderInline(parseInline(b.text, b.open), fade)}</p>;
      case "h": {
        const H = (["h3", "h4", "h5"] as const)[Math.min(b.level, 3) - 1]; // the reply sits below the page's own headings
        return <H key={i}>{renderInline(parseInline(b.text, b.open), fade)}</H>;
      }
      case "code":
        return <CodeBlock key={i} lang={b.lang} text={b.text} />;
      case "quote":
        return <blockquote key={i}>{renderBlocks(b.blocks, fade)}</blockquote>;
      case "list": {
        const L = b.ordered ? "ol" : "ul";
        return (
          <L key={i} start={b.ordered && b.start !== 1 ? b.start : undefined}>
            {b.items.map((item, j) => <li key={j}>{renderBlocks(item, fade)}</li>)}
          </L>
        );
      }
    }
  });
}

function renderInline(nodes: Inline[], fade: boolean): ReactNode[] {
  return nodes.map((n, i) => {
    if (typeof n === "string") return <Fragment key={i}>{fade ? words(n) : n}</Fragment>;
    switch (n.k) {
      case "code": return <code key={i} className={fade ? "w" : undefined}>{n.text}</code>;
      case "b": return <strong key={i}>{renderInline(n.kids, fade)}</strong>;
      case "i": return <em key={i}>{renderInline(n.kids, fade)}</em>;
      case "a":
        // A link still streaming has no href yet; it keeps the same element so nothing remounts once it arrives.
        if (!n.href) return <a key={i}>{renderInline(n.kids, fade)}</a>;
        return (
          <Fragment key={i}>
            <a href={n.href} title={n.href} onClick={open(n.href)} onAuxClick={open(n.href)}>{renderInline(n.kids, fade)}</a>
            {/* Replies can echo text planted in a file, so a link never hides where it goes. */}
            {label(n.kids) !== n.href && <span className="md-host"> ({new URL(n.href).host})</span>}
          </Fragment>
        );
    }
  });
}

const label = (nodes: Inline[]): string => nodes.map((n) => (typeof n === "string" ? n : "text" in n ? n.text : label(n.kids))).join("");

/** Opens the link in the default browser; the webview itself never navigates. */
const open = (href: string) => (e: MouseEvent) => {
  e.preventDefault();
  openExternal(href).catch(() => {});
};

/** Each word (with the space before it) in its own span, so only words that just arrived fade in. */
const words = (s: string) => s.match(/\s*\S+|\s+/g)?.map((w, i) => <span key={i} className="w">{w}</span>);

function CodeBlock({ lang, text }: { lang: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(text).then(() => {
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }, () => {});
  return (
    <div className="md-code">
      <div className="md-code-bar">
        <span>{lang}</span>
        <button type="button" className="md-copy" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        <span className="sr-only" aria-live="polite">{copied ? "Code copied" : ""}</span>
      </div>
      {/* Focusable so the keyboard can scroll long lines sideways. */}
      <pre tabIndex={0} aria-label={lang ? `${lang} code` : "Code"}><code>{text}</code></pre>
    </div>
  );
}
