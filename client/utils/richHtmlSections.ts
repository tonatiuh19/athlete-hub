export interface RichHtmlSection {
  title: string;
  html: string;
}

export interface RichHtmlSplit {
  /** Content before the first section title (always shown). */
  intro: string;
  sections: RichHtmlSection[];
}

const HEADING_TAGS = new Set(["H2", "H3", "H4"]);
/** "Derechos del corredor:" style labels longer than this are body text, not titles. */
const MAX_TITLE_LENGTH = 80;

function cleanTitle(text: string): string {
  return text.replace(/\s+/g, " ").replace(/[:：]\s*$/, "").trim();
}

/**
 * A bold label at the start of a paragraph ending in ":" (e.g. `<p><strong>REQUISITOS:</strong>
 * Firmar…</p>`) acts as a section title. Returns the title and the rest of the paragraph.
 */
function boldLabel(el: Element): { title: string; restHtml: string } | null {
  if (el.tagName !== "P") return null;
  const first = Array.from(el.childNodes).find(
    (n) => !(n.nodeType === 3 && !n.textContent?.trim()),
  );
  if (!first || first.nodeType !== 1) return null;
  const strong = first as Element;
  if (strong.tagName !== "STRONG" && strong.tagName !== "B") return null;
  const label = strong.textContent?.trim() ?? "";
  if (!label.endsWith(":") || label.length > MAX_TITLE_LENGTH) return null;
  const clone = el.cloneNode(true) as Element;
  const cloneFirst = Array.from(clone.childNodes).find(
    (n) => !(n.nodeType === 3 && !n.textContent?.trim()),
  );
  cloneFirst?.parentNode?.removeChild(cloneFirst);
  const restText = clone.textContent?.trim() ?? "";
  return { title: cleanTitle(label), restHtml: restText ? clone.outerHTML : "" };
}

/**
 * Splits organizer rich text into an intro + titled sections so long convocatorias can be
 * shown as collapsible panels. Input must already be sanitized. Browser-only (DOMParser).
 */
export function splitRichHtmlSections(html: string): RichHtmlSplit {
  const doc = new DOMParser().parseFromString(`<div id="root">${html}</div>`, "text/html");
  const root = doc.getElementById("root");
  if (!root) return { intro: html, sections: [] };

  const introParts: string[] = [];
  const sections: { title: string; parts: string[] }[] = [];

  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType === 3) {
      const text = node.textContent?.trim();
      if (!text) continue;
      // Build via the DOM so decoded entities (e.g. "&lt;script&gt;") are re-escaped.
      const p = doc.createElement("p");
      p.textContent = text;
      (sections[sections.length - 1]?.parts ?? introParts).push(p.outerHTML);
      continue;
    }
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    if (HEADING_TAGS.has(el.tagName)) {
      const title = cleanTitle(el.textContent ?? "");
      if (title) {
        sections.push({ title, parts: [] });
        continue;
      }
    }
    const label = boldLabel(el);
    if (label) {
      sections.push({ title: label.title, parts: label.restHtml ? [label.restHtml] : [] });
      continue;
    }
    (sections[sections.length - 1]?.parts ?? introParts).push(el.outerHTML);
  }

  return {
    intro: introParts.join(""),
    sections: sections
      .map((s) => ({ title: s.title, html: s.parts.join("") }))
      .filter((s) => s.html.trim() !== ""),
  };
}
