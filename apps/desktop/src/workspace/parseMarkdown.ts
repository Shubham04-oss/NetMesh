// A small Markdown parser for agent replies. It builds plain data, never HTML, so React escapes every character.
// `open` marks the block the stream is still writing: an unclosed fence, `code`, **bold** or link there renders
// as if it were closed, so a half-finished reply doesn't flash raw markers.

export type Inline =
  | string
  | { k: "code"; text: string }
  | { k: "b" | "i"; kids: Inline[] }
  | { k: "a"; href: string; kids: Inline[] }; // href is "" while the URL is still streaming

export type Block =
  | { k: "p"; text: string; open?: boolean }
  | { k: "h"; level: number; text: string; open?: boolean }
  | { k: "code"; lang: string; text: string; open: boolean }
  | { k: "quote"; blocks: Block[] }
  | { k: "list"; ordered: boolean; start: number; items: Block[][] };

const FENCE = /^(\s*)(`{3,}|~{3,})\s*([^`\s]*)/;
const HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])[ \t]+/;
const QUOTE = /^ {0,3}> ?/;
const indent = (l: string) => /^\s*/.exec(l)![0].length;
const blank = (l: string) => !l.trim();

export function parseBlocks(src: string, open = false): Block[] {
  const lines = src.replace(/\r\n?/g, "\n").split("\n");
  // A fence still being typed ("`" or "``") would flash as a stray line, then vanish.
  if (open && /^\s*(`{1,2}|~{1,2})$/.test(lines[lines.length - 1])) lines.pop();
  const blocks = parseLines(lines);
  if (open) markOpen(blocks);
  return blocks;
}

function markOpen(blocks: Block[]) {
  const b = blocks[blocks.length - 1];
  if (!b) return;
  if (b.k === "p" || b.k === "h") b.open = true;
  else if (b.k === "quote") markOpen(b.blocks);
  else if (b.k === "list") markOpen(b.items[b.items.length - 1]);
}

function parseLines(lines: string[]): Block[] {
  const out: Block[] = [];
  let para: string[] = [];
  const flush = () => { if (para.length) out.push({ k: "p", text: para.join("\n") }); para = []; };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = FENCE.exec(line);
    // "```js x```" on one line is inline code, not a fence.
    if (fence && (fence[2][0] === "~" || !line.slice(fence[0].length).includes("`"))) {
      flush();
      const [, ind, mark, lang] = fence;
      const close = new RegExp(`^\\s*${mark[0]}{${mark.length},}\\s*$`);
      const body: string[] = [];
      let open = true;
      for (i++; i < lines.length; i++) {
        if (close.test(lines[i])) { open = false; break; }
        // Lines keep their own indentation, less the fence's (a fence inside a list item is indented).
        body.push(lines[i].slice(Math.min(ind.length, indent(lines[i]))));
      }
      out.push({ k: "code", lang, text: body.join("\n"), open });
      continue;
    }
    const h = HEADING.exec(line);
    if (h) { flush(); out.push({ k: "h", level: h[1].length, text: h[2] }); continue; }
    if (QUOTE.test(line)) {
      flush();
      const body: string[] = [];
      for (; i < lines.length && QUOTE.test(lines[i]); i++) body.push(lines[i].replace(QUOTE, ""));
      i--;
      out.push({ k: "quote", blocks: parseLines(body) });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      flush();
      const ordered = /\d/.test(item[2]);
      const list: Block = { k: "list", ordered, start: ordered ? parseInt(item[2], 10) : 1, items: [] };
      const base = item[1].length;
      while (i < lines.length) {
        const m = ITEM.exec(lines[i]);
        if (!m || m[1].length !== base || /\d/.test(m[2]) !== ordered) break;
        const col = m[0].length;
        const body = [lines[i].slice(col)];
        let lastBlank = false;
        for (i++; i < lines.length; i++) {
          const l = lines[i];
          if (blank(l)) { body.push(""); lastBlank = true; continue; }
          // Indented past the marker: part of this item. Unindented text right after it: a wrapped line.
          if (indent(l) > base) body.push(l.slice(Math.min(col, indent(l))));
          else if (!lastBlank && !ITEM.test(l) && !HEADING.test(l) && !FENCE.test(l) && !QUOTE.test(l)) body.push(l.trim());
          else break;
          lastBlank = false;
        }
        while (body.length && blank(body[body.length - 1])) body.pop();
        list.items.push(parseLines(body));
      }
      i--;
      out.push(list);
      continue;
    }
    if (blank(line)) flush();
    else para.push(line.trim());
  }
  flush();
  return out;
}

const URL_END = /[).,;:!?'"]+$/;
const isHttps = (u: string) => { try { return new URL(u).protocol === "https:"; } catch { return false; } };

/** Parses bold, italic, `code`, [links](https://…), bare https:// links and backslash escapes. */
export function parseInline(src: string, open = false): Inline[] {
  const out: Inline[] = [];
  let text = "";
  const push = (n: Inline) => { if (text) out.push(text); text = ""; out.push(n); };
  for (let i = 0; i < src.length;) {
    const c = src[i];
    const rest = src.slice(i);
    if (c === "\\" && /^[!-/:-@[-`{-~]$/.test(src[i + 1] ?? "")) { text += src[i + 1]; i += 2; continue; }
    if (c === "`") {
      const run = /^`+/.exec(rest)![0];
      const end = src.indexOf(run, i + run.length);
      if (end >= 0 || open) {
        const body = src.slice(i + run.length, end >= 0 ? end : undefined);
        push({ k: "code", text: run.length > 1 ? body.trim() : body });
        i = end >= 0 ? end + run.length : src.length;
        continue;
      }
      text += run; i += run.length; continue;
    }
    if (c === "*" || c === "_") {
      const mark = src[i + 1] === c ? c + c : c;
      const before = src[i - 1] ?? " ";
      const after = src[i + mark.length] ?? "";
      // An opener touches the next word; `_` never opens inside a word (snake_case).
      if (after && !/\s/.test(after) && !(c === "_" && /\w/.test(before))) {
        const end = findCloser(src, i + mark.length, mark);
        if (end >= 0 || open) {
          const kids = parseInline(src.slice(i + mark.length, end >= 0 ? end : undefined), open && end < 0);
          push({ k: mark.length === 2 ? "b" : "i", kids });
          i = end >= 0 ? end + mark.length : src.length;
          continue;
        }
      }
      text += mark; i += mark.length; continue;
    }
    if (c === "[") {
      const link = /^\[([^\]]*)\]\(\s*<?([^)\s<>"]*)>?\s*\)/.exec(rest);
      if (link) {
        const kids = parseInline(link[1]);
        if (isHttps(link[2])) push({ k: "a", href: link[2], kids });
        else { if (text) out.push(text); text = ""; out.push(...kids); } // only https links open; others stay text
        i += link[0].length;
        continue;
      }
      const partial = open && /^\[([^\]]*)(\]\([^)]*)?$/.exec(rest);
      if (partial) { push({ k: "a", href: "", kids: parseInline(partial[1], true) }); break; }
    }
    if ((c === "h" || c === "H") && /\W/.test(src[i - 1] ?? " ")) {
      const url = /^https:\/\/[^\s<>"]+/i.exec(rest)?.[0].replace(URL_END, "");
      if (url && isHttps(url)) { push({ k: "a", href: url, kids: [url] }); i += url.length; continue; }
    }
    text += c; i++;
  }
  if (text) out.push(text);
  return out;
}

/** Finds the closing `mark`: it follows a non-space and, for `_`, doesn't sit inside a word. */
function findCloser(src: string, from: number, mark: string): number {
  for (let j = src.indexOf(mark, from); j >= 0; j = src.indexOf(mark, j + 1)) {
    if (j === from || /\s/.test(src[j - 1])) continue;
    if (mark[0] === "_" && /\w/.test(src[j + mark.length] ?? "")) continue;
    if (mark.length === 1 && src[j + 1] === mark) { j++; continue; } // `**` is bold's, not italic's
    return j;
  }
  return -1;
}
