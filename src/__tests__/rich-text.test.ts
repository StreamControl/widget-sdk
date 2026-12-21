import { describe, expect, it } from "vite-plus/test";

import { richTextToHtml } from "../rich-text";
import { servedExport } from "./served-export";

const text = (value: string, style = "") => ({ type: "text", text: value, format: 0, style });
const doc = (...children: unknown[]) =>
  JSON.stringify({
    root: { type: "root", children: [{ type: "paragraph", format: 2, children }] },
  });

describe("richTextToHtml", () => {
  it("fills in the timer and the counter where the editor put their tokens", () => {
    const html = richTextToHtml(
      doc(text("Left: "), { type: "timer", style: "color: #ff0000;" }, text(" / "), {
        type: "counter",
      }),
      { timer: "01:02:03", counter: 7 },
    );

    expect(html).toContain('<span style="color: #ff0000">01:02:03</span>');
    expect(html).toContain("<span>7</span>");
    expect(html).toContain("text-align:center");
  });

  it("escapes text and styles, so a value cannot add markup", () => {
    const html = richTextToHtml(doc(text("<b>hi</b>", 'font-family: "Hypatia Sans"')));

    expect(html).toContain("&lt;b&gt;hi&lt;/b&gt;");
    expect(html).toContain('style="font-family: &quot;Hypatia Sans&quot;"');
  });

  it("gives nothing for JSON that is not the editor's", () => {
    expect(richTextToHtml("not json")).toBe("");
    expect(richTextToHtml(JSON.stringify({ nodes: [] }))).toBe("");
  });

  it("runs alone, as the SDK serves it inside the widget's frame", () => {
    const served = servedExport<typeof richTextToHtml>("richTextToHtml");

    expect(served(doc(text("a")), {})).toBe(richTextToHtml(doc(text("a")), {}));
  });
});
