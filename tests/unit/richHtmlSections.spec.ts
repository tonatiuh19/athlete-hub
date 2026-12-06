/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from "vitest";
import { splitRichHtmlSections } from "@/utils/richHtmlSections";

describe("splitRichHtmlSections", () => {
  it("splits at bold 'Label:' paragraphs, keeping the rest of the paragraph", () => {
    const html =
      "<p>Medio maratón 2027.</p>" +
      "<p><strong>Entrega de kits:</strong></p><p>6 de agosto, 4pm a 7pm.</p>" +
      "<p><strong>Derechos del Corredor:</strong></p><p>Número, medalla.</p>" +
      "<p><strong>REQUISITOS:</strong> Firmar carta de exoneración.</p>";
    const r = splitRichHtmlSections(html);
    expect(r.intro).toBe("<p>Medio maratón 2027.</p>");
    expect(r.sections.map((s) => s.title)).toEqual([
      "Entrega de kits",
      "Derechos del Corredor",
      "REQUISITOS",
    ]);
    expect(r.sections[2].html).toContain("Firmar carta de exoneración.");
    expect(r.sections[2].html).not.toContain("REQUISITOS");
  });

  it("splits at headings", () => {
    const r = splitRichHtmlSections("<h2>Convocatoria</h2><p>A</p><h3>Premios</h3><p>B</p>");
    expect(r.sections).toEqual([
      { title: "Convocatoria", html: "<p>A</p>" },
      { title: "Premios", html: "<p>B</p>" },
    ]);
  });

  it("ignores long bold sentences and empty sections", () => {
    const long = `<p><strong>${"Muy importante ".repeat(8)}:</strong> texto</p>`;
    expect(splitRichHtmlSections(long).sections).toEqual([]);
    expect(splitRichHtmlSections("<h2>Vacía</h2>").sections).toEqual([]);
  });

  it("re-escapes loose text so decoded entities never become markup", () => {
    const r = splitRichHtmlSections("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(r.intro).toBe("<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>");
  });
});
