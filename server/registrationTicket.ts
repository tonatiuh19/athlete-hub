import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import QRCode from "qrcode";

/**
 * Registration "ticket / pass" helpers shared by the confirmation email (inline CID QR image +
 * printable PDF attachment). The QR always encodes the raw `registrations.qr_code_token` — the
 * exact value the staff check-in scanner reads — and is never exposed through a URL.
 */

export const TICKET_QR_CONTENT_ID = "triboo-ticket-qr";

export type TicketLocale = "en" | "es";

export interface TicketPriceBreakdown {
  currency: string;
  registrationCents: number;
  extrasCents: number;
  serviceFeeCents: number;
  /** v2 fee plans: Triboo fee + IVA and processing fee + IVA (sum == serviceFeeCents). */
  tribooFeeTotalCents?: number | null;
  processingFeeTotalCents?: number | null;
  paymentMethod?: "card" | "oxxo" | "spei" | null;
  discountCents: number;
  totalCents: number;
}

export interface TicketFeeParts {
  tribooFeeCents: number;
  tribooFeeIvaCents: number;
  processorFeeCents: number;
  processorFeeIvaCents: number;
  method: "card" | "oxxo" | "spei" | null;
}

/** Parses the `payment_fee_parts_json` column of the confirmation query (v2 payments only). */
export function parseTicketFeeParts(raw: unknown): TicketFeeParts | null {
  if (raw == null) return null;
  let o: Record<string, unknown>;
  try {
    o = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!o || typeof o !== "object" || o.triboo_fee_cents == null || o.processor_fee_cents == null) return null;
  const n = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
  const m = String(o.payment_method_type ?? "");
  return {
    tribooFeeCents: n(o.triboo_fee_cents),
    tribooFeeIvaCents: n(o.triboo_fee_iva_cents),
    processorFeeCents: n(o.processor_fee_cents),
    processorFeeIvaCents: n(o.processor_fee_iva_cents),
    method: m === "card" || m === "oxxo" || m === "spei" ? m : null,
  };
}

export interface TicketFieldAnswer {
  label: string;
  value: string;
}

export interface RegistrationTicketDetails {
  locale: TicketLocale;
  athleteFullName: string;
  eventTitle: string;
  categoryName: string;
  registrationNumber: string;
  bibNumber?: string | null;
  /** Pre-formatted in the event timezone (see formatTicketEventDate) */
  eventDateLabel?: string | null;
  locationLabel?: string | null;
  organizerName?: string | null;
  price?: TicketPriceBreakdown | null;
  fieldAnswers?: TicketFieldAnswer[];
  isSimulation?: boolean;
  /** Footer host label, e.g. "triboosport.com" */
  appHost?: string | null;
}

/** QR PNG (email-safe: no SVG, no data URI) of the raw check-in token. */
export async function generateTicketQrPng(qrToken: string): Promise<Buffer> {
  const token = String(qrToken ?? "").trim();
  if (!token) throw new Error("QR token missing");
  return QRCode.toBuffer(token, {
    type: "png",
    errorCorrectionLevel: "M",
    margin: 2,
    width: 360,
    color: { dark: "#05070DFF", light: "#FFFFFFFF" },
  });
}

/** "sábado, 14 de marzo de 2027, 7:00 a.m. (America/Mexico_City)" in the event timezone. */
export function formatTicketEventDate(
  startDate: Date | string | null | undefined,
  timeZone: string | null | undefined,
  locale: TicketLocale,
): string | null {
  if (!startDate) return null;
  const d = startDate instanceof Date ? startDate : new Date(String(startDate).replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(startDate)) ? "" : "Z"));
  if (Number.isNaN(d.getTime())) return null;
  const tz = timeZone?.trim() || "America/Mexico_City";
  try {
    return new Intl.DateTimeFormat(locale === "en" ? "en-US" : "es-MX", {
      timeZone: tz,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(d);
  } catch {
    return d.toISOString();
  }
}

export function formatTicketLocation(parts: {
  name?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
}): string | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [parts.name, parts.address, parts.city, parts.state]) {
    const v = String(raw ?? "").trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  return out.length ? out.join(", ") : null;
}

/** "$1,234.50 MXN" — same style as the rest of Triboo emails (formatMxn). */
export function formatTicketMoney(cents: number, currency = "MXN", _locale: TicketLocale = "es"): string {
  const amount = ((Number(cents) || 0) / 100).toLocaleString("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `$${amount} ${(currency || "MXN").toUpperCase()}`;
}

/** Discount is not stored as an amount: derive it from what was charged vs. the line items. */
export function computeTicketPriceBreakdown(input: {
  currency?: string | null;
  priceCents: number;
  serviceFeeCents: number;
  extrasCents: number;
  totalCents: number;
  /** Single-registration v2 payment parts; ignored unless they add up to serviceFeeCents. */
  feeParts?: TicketFeeParts | null;
}): TicketPriceBreakdown {
  const registrationCents = Math.max(0, Number(input.priceCents) || 0);
  const serviceFeeCents = Math.max(0, Number(input.serviceFeeCents) || 0);
  const extrasCents = Math.max(0, Number(input.extrasCents) || 0);
  const totalCents = Math.max(0, Number(input.totalCents) || 0);
  const fp = input.feeParts;
  const triboo = fp ? fp.tribooFeeCents + fp.tribooFeeIvaCents : 0;
  const processing = fp ? fp.processorFeeCents + fp.processorFeeIvaCents : 0;
  // Group orders split one payment across registrations: only itemize when parts match this row.
  const split = Boolean(fp) && serviceFeeCents > 0 && triboo + processing === serviceFeeCents;
  return {
    currency: (input.currency || "MXN").toUpperCase(),
    registrationCents,
    extrasCents,
    serviceFeeCents,
    ...(split
      ? { tribooFeeTotalCents: triboo, processingFeeTotalCents: processing, paymentMethod: fp!.method }
      : {}),
    discountCents: Math.max(0, registrationCents + extrasCents + serviceFeeCents - totalCents),
    totalCents,
  };
}

export function ticketStrings(locale: TicketLocale) {
  const en = locale === "en";
  return {
    passTitle: en ? "Event pass" : "Pase de evento",
    cta: en ? "View in Mi Triboo" : "Ver en Mi Triboo",
    viewPass: en ? "View my pass" : "Ver mi pase",
    viewPassHint: en
      ? "Can't see the QR? Open your pass in Mi Triboo (sign-in required)."
      : "¿No ves el QR? Abre tu pase en Mi Triboo (requiere iniciar sesión).",
    athlete: en ? "Athlete" : "Atleta",
    category: en ? "Category / distance" : "Categoría / distancia",
    folio: en ? "Folio" : "Folio",
    bib: en ? "Bib" : "Número",
    date: en ? "Date & time" : "Fecha y hora",
    location: en ? "Location" : "Ubicación",
    organizer: en ? "Organizer" : "Organizador",
    priceHeading: en ? "Payment summary" : "Resumen de pago",
    registration: en ? "Ticket price" : "Precio del boleto",
    extras: en ? "Extras" : "Extras",
    serviceFee: en ? "Service fee" : "Cargo por servicio",
    tribooFee: en ? "Triboo service fee" : "Cargo por servicio Triboo",
    processingFee: en ? "Payment processing" : "Procesamiento de pago",
    methods: en
      ? { card: "card", oxxo: "OXXO", spei: "SPEI" }
      : { card: "tarjeta", oxxo: "OXXO", spei: "SPEI" },
    discount: en ? "Discount" : "Descuento",
    total: en ? "Total" : "Total",
    free: en ? "Free" : "Gratis",
    answersHeading: en ? "Your registration answers" : "Tus respuestas de inscripción",
    qrAlt: en
      ? "Check-in QR code for your registration"
      : "Código QR de check-in de tu inscripción",
    qrHint: en
      ? "Show this QR at packet pickup / check-in. Do not share it."
      : "Muestra este QR en la entrega de kits / check-in. No lo compartas.",
    pdfNote: en
      ? "A printable PDF pass is attached to this email."
      : "Adjuntamos tu pase en PDF listo para imprimir.",
    simulation: en ? "SIMULATION — not valid for entry" : "SIMULACIÓN — no válido para acceso",
  };
}

/** pdf-lib standard fonts are WinAnsi: drop characters they cannot encode instead of throwing. */
function winAnsi(text: string): string {
  return String(text ?? "")
    .normalize("NFC")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[\u00A0\u202F]/g, " ")
    .replace(/[^\x20-\x7E\u00A1-\u00FF\n]/g, "");
}

function wrap(text: string, font: { widthOfTextAtSize(t: string, s: number): number }, size: number, maxWidth: number): string[] {
  const words = winAnsi(text).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
}

/** One-page printable pass (US Letter) with the same QR + details as the email card. */
export async function buildRegistrationTicketPdf(
  details: RegistrationTicketDetails,
  qrPng: Buffer | Uint8Array,
): Promise<Uint8Array> {
  const s = ticketStrings(details.locale);
  const doc = await PDFDocument.create();
  doc.setTitle(`${winAnsi(details.eventTitle)} - ${details.registrationNumber}`);
  doc.setProducer("Triboo Sport");
  const page = doc.addPage([612, 792]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const qr = await doc.embedPng(qrPng);

  const ink = rgb(0.07, 0.08, 0.1);
  const dim = rgb(0.42, 0.42, 0.45);
  const orange = rgb(1, 0.353, 0.122);
  const margin = 48;
  const width = 612 - margin * 2;

  // Header band
  page.drawRectangle({ x: 0, y: 712, width: 612, height: 80, color: rgb(0.02, 0.027, 0.05) });
  page.drawRectangle({ x: 0, y: 708, width: 612, height: 4, color: orange });
  page.drawText("TRIBOO SPORT", { x: margin, y: 752, size: 12, font: bold, color: orange });
  page.drawText(winAnsi(s.passTitle.toUpperCase()), { x: margin, y: 730, size: 18, font: bold, color: rgb(1, 1, 1) });

  let y = 680;
  for (const line of wrap(details.eventTitle, bold, 20, width)) {
    page.drawText(line, { x: margin, y, size: 20, font: bold, color: ink });
    y -= 26;
  }
  if (details.isSimulation) {
    page.drawText(winAnsi(s.simulation), { x: margin, y, size: 11, font: bold, color: orange });
    y -= 18;
  }

  // QR on the right, details on the left
  const qrSize = 190;
  const qrTop = y - 4;
  page.drawRectangle({ x: 612 - margin - qrSize - 8, y: qrTop - qrSize - 8, width: qrSize + 16, height: qrSize + 16, borderColor: orange, borderWidth: 2, color: rgb(1, 1, 1) });
  page.drawImage(qr, { x: 612 - margin - qrSize, y: qrTop - qrSize, width: qrSize, height: qrSize });

  const colWidth = width - qrSize - 32;
  const row = (label: string, value: string | null | undefined, big = false) => {
    if (!value) return;
    page.drawText(winAnsi(label.toUpperCase()), { x: margin, y, size: 8, font: bold, color: dim });
    y -= big ? 20 : 15;
    for (const line of wrap(value, bold, big ? 16 : 12, colWidth)) {
      page.drawText(line, { x: margin, y, size: big ? 16 : 12, font: bold, color: ink });
      y -= big ? 19 : 15;
    }
    y -= 8;
  };
  row(s.athlete, details.athleteFullName, true);
  row(s.category, details.categoryName, true);
  row(s.folio, details.registrationNumber);
  if (details.bibNumber && details.bibNumber !== details.registrationNumber) row(s.bib, details.bibNumber);
  row(s.date, details.eventDateLabel);
  row(s.location, details.locationLabel);
  row(s.organizer, details.organizerName);

  y = Math.min(y, qrTop - qrSize - 24);
  for (const line of wrap(s.qrHint, font, 9, width)) {
    page.drawText(line, { x: margin, y, size: 9, font, color: dim });
    y -= 12;
  }
  y -= 10;

  const section = (title: string) => {
    page.drawLine({ start: { x: margin, y: y + 6 }, end: { x: 612 - margin, y: y + 6 }, thickness: 1, color: rgb(0.85, 0.85, 0.87) });
    y -= 12;
    page.drawText(winAnsi(title.toUpperCase()), { x: margin, y, size: 9, font: bold, color: orange });
    y -= 16;
  };
  const kv = (label: string, value: string, strong = false) => {
    if (y < 60) return;
    const f = strong ? bold : font;
    const v = winAnsi(value);
    page.drawText(winAnsi(label), { x: margin, y, size: 10, font: f, color: ink });
    page.drawText(v, { x: 612 - margin - f.widthOfTextAtSize(v, 10), y, size: 10, font: f, color: ink });
    y -= 15;
  };

  const p = details.price;
  if (p) {
    section(s.priceHeading);
    const m = (c: number) => formatTicketMoney(c, p.currency, details.locale);
    kv(s.registration, p.registrationCents > 0 ? m(p.registrationCents) : s.free);
    if (p.extrasCents > 0) kv(s.extras, m(p.extrasCents));
    for (const [label, cents] of ticketFeeRows(p, s)) kv(label, m(cents));
    if (p.discountCents > 0) kv(s.discount, `-${m(p.discountCents)}`);
    kv(s.total, m(p.totalCents), true);
    y -= 6;
  }

  const answers = (details.fieldAnswers ?? []).filter((a) => a.value.trim());
  if (answers.length) {
    section(s.answersHeading);
    for (const a of answers) {
      if (y < 60) break;
      const lines = wrap(`${a.label}: ${a.value}`, font, 10, width);
      for (const line of lines) {
        if (y < 60) break;
        page.drawText(line, { x: margin, y, size: 10, font, color: ink });
        y -= 13;
      }
    }
  }

  page.drawText(winAnsi(details.registrationNumber), { x: margin, y: 32, size: 8, font, color: dim });
  const host = winAnsi(details.appHost ?? "");
  if (host) page.drawText(host, { x: 612 - margin - font.widthOfTextAtSize(host, 8), y: 32, size: 8, font, color: dim });

  return doc.save();
}

/** Fee rows for the pass / email: split (v2) or a single legacy service-fee row. */
export function ticketFeeRows(
  p: TicketPriceBreakdown,
  s: ReturnType<typeof ticketStrings>,
): Array<[string, number]> {
  if (p.tribooFeeTotalCents != null && p.processingFeeTotalCents != null) {
    const method = p.paymentMethod ? ` (${s.methods[p.paymentMethod]})` : "";
    return [
      [s.tribooFee, p.tribooFeeTotalCents],
      [`${s.processingFee}${method}`, p.processingFeeTotalCents],
    ];
  }
  return p.serviceFeeCents > 0 ? [[s.serviceFee, p.serviceFeeCents]] : [];
}
