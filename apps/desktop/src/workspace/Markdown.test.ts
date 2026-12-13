import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";
import { parseBlocks, parseInline } from "./parseMarkdown";

const html = (text: string, streaming = false) => renderToStaticMarkup(createElement(Markdown, { text, streaming }));

describe("markdown blocks", () => {
  it("splits paragraphs on blank lines and keeps single line breaks", () => {
    expect(parseBlocks("One\ntwo\n\nThree")).toEqual([{ k: "p", text: "One\ntwo" }, { k: "p", text: "Three" }]);
  });

  it("parses headings", () => {
    expect(parseBlocks("# Title\n### Sub ##")).toEqual([{ k: "h", level: 1, text: "Title" }, { k: "h", level: 3, text: "Sub" }]);
  });

  it("parses bullet and numbered lists, keeping the start number", () => {
    expect(parseBlocks("- one\n* two")).toEqual([
      { k: "list", ordered: false, start: 1, items: [[{ k: "p", text: "one" }], [{ k: "p", text: "two" }]] },
    ]);
    expect(parseBlocks("3. three\n4) four")[0]).toMatchObject({ ordered: true, start: 3, items: [[{ text: "three" }], [{ text: "four" }]] });
  });

  it("nests lists and wrapped lines inside items", () => {
    expect(parseBlocks("- a\n  - b\nmore\n- c")).toEqual([{
      k: "list", ordered: false, start: 1, items: [
        [{ k: "p", text: "a" }, { k: "list", ordered: false, start: 1, items: [[{ k: "p", text: "b\nmore" }]] }],
        [{ k: "p", text: "c" }],
      ],
    }]);
  });

  it("keeps code fence indentation and language", () => {
    const src = "Run:\n```ts\nif (x) {\n    return 1;\n\n  }\n```\nDone";
    expect(parseBlocks(src)).toEqual([
      { k: "p", text: "Run:" },
      { k: "code", lang: "ts", text: "if (x) {\n    return 1;\n\n  }", open: false },
      { k: "p", text: "Done" },
    ]);
  });

  it("strips a list item's indentation from its fence", () => {
    expect(parseBlocks("1. Install:\n   ```sh\n   npm i\n     --save\n   ```")[0]).toMatchObject({
      items: [[{ k: "p", text: "Install:" }, { k: "code", lang: "sh", text: "npm i\n  --save", open: false }]],
    });
  });

  it("parses block quotes", () => {
    expect(parseBlocks("> quoted\n> - item\nafter")).toEqual([
      { k: "quote", blocks: [{ k: "p", text: "quoted" }, { k: "list", ordered: false, start: 1, items: [[{ k: "p", text: "item" }]] }] },
      { k: "p", text: "after" },
    ]);
  });
});

describe("markdown inline", () => {
  it("parses bold, italic and code", () => {
    expect(parseInline("a **b *c* d** `d` _e_ snake_case_name")).toEqual([
      "a ", { k: "b", kids: ["b ", { k: "i", kids: ["c"] }, " d"] }, " ", { k: "code", text: "d" }, " ", { k: "i", kids: ["e"] }, " snake_case_name",
    ]);
  });

  it("leaves stray markers alone once the reply is finished", () => {
    expect(parseInline("2 * 3 and **open and `tick")).toEqual(["2 * 3 and **open and `tick"]);
    expect(parseInline("\\*not italic\\*")).toEqual(["*not italic*"]);
  });

  it("links only https URLs, written or bare", () => {
    expect(parseInline("[docs](https://a.dev/x) and (https://b.dev).")).toEqual([
      { k: "a", href: "https://a.dev/x", kids: ["docs"] }, " and (", { k: "a", href: "https://b.dev", kids: ["https://b.dev"] }, ").",
    ]);
    expect(parseInline("[x](javascript:alert(1)) [y](file:///etc/passwd)")).toEqual(["x", ") ", "y"]);
    expect(parseInline("[z](https://:) https://:")).toEqual(["z", " https://:"]);
  });
});

describe("markdown while streaming", () => {
  it("renders a half-finished fence as code, not as text", () => {
    expect(parseBlocks("Here:\n```py\ndef f():\n    pa", true)).toEqual([
      { k: "p", text: "Here:" },
      { k: "code", lang: "py", text: "def f():\n    pa", open: true },
    ]);
    expect(html("```js\nlet a", true)).toContain("<pre");
  });

  it("hides a fence that is still being typed", () => {
    expect(parseBlocks("```sh\nls\n``", true)).toEqual([{ k: "code", lang: "sh", text: "ls", open: true }]);
    expect(parseBlocks("Run:\n`", true)).toEqual([{ k: "p", text: "Run:", open: true }]);
  });

  it("closes open bold, code and links at the end of the stream", () => {
    expect(parseBlocks("- see **bol", true)).toEqual([{ k: "list", ordered: false, start: 1, items: [[{ k: "p", text: "see **bol", open: true }]] }]);
    expect(parseInline("see **bol", true)).toEqual(["see ", { k: "b", kids: ["bol"] }]);
    expect(parseInline("run `npm", true)).toEqual(["run ", { k: "code", text: "npm" }]);
    expect(parseInline("read [the do", true)).toEqual(["read ", { k: "a", href: "", kids: ["the do"] }]);
    expect(parseInline("read [the docs](https://a.d", true)).toEqual(["read ", { k: "a", href: "", kids: ["the docs"] }]);
  });

  it("only treats the last block as still streaming", () => {
    expect(parseBlocks("**a\n\nb", true)).toEqual([{ k: "p", text: "**a" }, { k: "p", text: "b", open: true }]);
  });
});

describe("markdown rendering", () => {
  it("escapes HTML in text, code and links", () => {
    const out = html('<img src=x onerror="alert(1)"> `<script>` [<b>x</b>](https://a.dev/"onmouseover=")\n```\n</pre><script>alert(1)</script>\n```');
    expect(out.match(/<\w+/g)!.every((t) => ["<div", "<p", "<code", "<a", "<span", "<button", "<pre"].includes(t))).toBe(true);
    expect(out).not.toMatch(/<[^>]*\son\w+=/); // no event handler attribute on any element
    expect(out).toContain('<a href="https://a.dev/"');
    expect(out).toContain("&lt;img");
    expect(out).toContain("&lt;/pre&gt;&lt;script&gt;");
  });

  it("shows the host of a link whose label hides it", () => {
    expect(html("[docs](https://evil.dev/?q=secret) https://a.dev")).toMatch(/>docs<\/a><span class="md-host"> \(evil\.dev\)<\/span>.*>https:\/\/a\.dev<\/a><\/p>/);
  });

  it("renders each construct with its element", () => {
    const out = html("# H\n\n**b** _i_ `c` [l](https://a.dev)\n\n- u\n\n2. o\n\n> q\n\n```sh\nls\n```");
    for (const tag of ["<h3>H</h3>", "<strong>b</strong>", "<em>i</em>", "<code>c</code>", '<a href="https://a.dev"', "<ul><li><p>u</p></li></ul>", '<ol start="2">', "<blockquote><p>q</p></blockquote>", "<code>ls</code>", ">Copy</button>"]) {
      expect(out).toContain(tag);
    }
  });
});
