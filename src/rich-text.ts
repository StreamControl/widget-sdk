/** The widest padding a rich text's background may have, in pixels. */
export const MAX_RICH_TEXT_BACKGROUND_SIZE_PX = 100;

/** The values of the tokens a rich text shows: a timer's time and a counter's value. */
export interface RichTextTokens {
  timer?: string;
  counter?: number | string;
}

/**
 * The HTML of a rich text field: the JSON of the overlay's rich text editor, with its tokens filled in.
 * The OBS page draws text sources with it, and widgets draw their rich text fields with it, so both look
 * the same. Invalid JSON gives an empty string.
 *
 * Keep this function self-contained: it must not use anything from outside its body (imports, module
 * constants, helpers). The SDK serves its source text inside the widget's iframe, where no bundler
 * resolves imports.
 */
export function richTextToHtml(json: string, tokens: RichTextTokens = {}): string {
  interface Node {
    type: string;
    text?: string;
    format?: number | string;
    style?: string;
    children?: Node[];
  }

  const maxBackgroundSize = 100;
  const documentBackgroundProps = [
    "--overlay-background-color",
    "--overlay-background-size",
    "background-color",
    "padding",
    "padding-inline",
    "box-decoration-break",
    "-webkit-box-decoration-break",
  ];
  const paragraphAlign: Record<number, string> = {
    1: "left",
    2: "center",
    3: "right",
    4: "justify",
    5: "start",
    6: "end",
  };

  const escapeHtml = (text: string) =>
    text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const formatToCss = (format: number) => {
    const parts: string[] = [];
    if (format & 1) parts.push("font-weight:bold");
    if (format & 2) parts.push("font-style:italic");
    const decorations: string[] = [];
    if (format & 4) decorations.push("line-through"); // IS_STRIKETHROUGH = 4
    if (format & 8) decorations.push("underline"); // IS_UNDERLINE = 8
    if (decorations.length) parts.push(`text-decoration:${decorations.join(" ")}`);
    return parts.join(";");
  };

  // The document's background is drawn once around the whole text, not on each span.
  const stripDocumentBackground = (style: string | undefined) => {
    if (!style) return style;
    const remaining = style
      .split(";")
      .map((part) => part.trim())
      .filter(
        (part) =>
          part && !documentBackgroundProps.includes(part.slice(0, part.indexOf(":")).trim()),
      );
    return remaining.length ? `${remaining.join(";")};` : undefined;
  };

  const styleProp = (style: string, prop: string) => {
    const match = style.match(
      new RegExp(`(?:^|;)\\s*${prop.replace(/-/g, "\\-")}\\s*:\\s*([^;]+)`),
    );
    return match ? match[1].trim() : "";
  };

  const span = (node: Node, content: string) => {
    const parts: string[] = [];
    const formatCss = formatToCss(typeof node.format === "number" ? node.format : 0);
    if (formatCss) parts.push(formatCss);
    const nodeStyle = stripDocumentBackground(node.style);
    if (nodeStyle) parts.push(nodeStyle.replace(/;$/, ""));
    const style = parts.join(";");
    return `<span${style ? ` style="${escapeHtml(style)}"` : ""}>${content}</span>`;
  };

  const serializeNode = (node: Node) => {
    if (node.type === "linebreak") return "<br>";
    if (node.type === "counter") return span(node, escapeHtml(String(tokens.counter ?? 0)));
    if (node.type === "timer") return span(node, escapeHtml(tokens.timer ?? ""));
    return span(node, escapeHtml(node.text ?? ""));
  };

  // Lexical <0.20 stores a paragraph's alignment as a number, >=0.20 as a string.
  const resolveAlign = (format: number | string | undefined) =>
    typeof format === "string" ? format || "left" : (paragraphAlign[format ?? 0] ?? "left");

  const resolveBackground = (paragraphs: Node[]) => {
    for (const paragraph of paragraphs) {
      for (const child of paragraph.children ?? []) {
        if (!child.style) continue;
        const color =
          styleProp(child.style, "--overlay-background-color") ||
          styleProp(child.style, "background-color");
        const rawSize =
          styleProp(child.style, "--overlay-background-size") ||
          styleProp(child.style, "padding") ||
          styleProp(child.style, "padding-inline");
        if (!color && !rawSize) continue;
        const size = Number.parseFloat(rawSize);
        return {
          color: color || "transparent",
          size: Number.isFinite(size) ? Math.min(maxBackgroundSize, Math.max(0, size)) : 0,
        };
      }
    }

    return { color: "transparent", size: 0 };
  };

  // The first line-height among a paragraph's children. Lists often start with a linebreak, which has
  // no style, so reading only the first child would miss it (as SyncLineHeightPlugin in the editor does).
  const resolveLineHeight = (children: Node[]) => {
    for (const child of children) {
      if (!child.style) continue;
      const lineHeight = styleProp(child.style, "line-height");
      if (lineHeight) return lineHeight;
    }

    return "";
  };

  let state: { root?: { children?: Node[] } } | null;
  try {
    state = JSON.parse(json) as { root?: { children?: Node[] } } | null;
  } catch {
    return "";
  }

  const paragraphs = state?.root?.children ?? [];
  const background = resolveBackground(paragraphs);

  // Empty paragraphs inherit the document's line-height instead of the browser default.
  let documentLineHeight = "";
  for (const paragraph of paragraphs) {
    const lineHeight = resolveLineHeight(paragraph.children ?? []);
    if (lineHeight) {
      documentLineHeight = lineHeight;
      break;
    }
  }

  const inner = paragraphs
    .map((paragraph) => {
      const children = paragraph.children ?? [];
      const serialized = children.map(serializeNode).join("");
      // Like Lexical's "managed line break": a block that ends with a linebreak shows one more line.
      const endsWithLineBreak = children[children.length - 1]?.type === "linebreak";
      // &nbsp; instead of <br> for an empty paragraph: in pre-wrap a <br> makes two lines.
      const content = serialized ? serialized + (endsWithLineBreak ? "<br>" : "") : "&nbsp;";
      const lineHeight = resolveLineHeight(children) || documentLineHeight;
      const style = `text-align:${resolveAlign(paragraph.format)};margin:0${lineHeight ? `;line-height:${lineHeight}` : ""}`;
      return `<div style="${escapeHtml(style)}">${content}</div>`;
    })
    .join("");
  const backgroundStyle =
    background.color !== "transparent" || background.size > 0
      ? `;background-color:${background.color};padding:${background.size}px`
      : "";
  return inner
    ? `<div style="${escapeHtml(`white-space:pre-wrap;font-family:Arial;font-size:48px;color:#ffffff;width:100%${backgroundStyle}`)}">${inner}</div>`
    : "";
}
