import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

export interface InvoicePdfLineItem {
  description: string;
  itemType: string;
  quantity: number;
  unitAmountPaise: number;
  lineTotalPaise: number;
}

export interface InvoicePdfData {
  invoiceNo: string;
  status: string;
  issueDate: string;
  dueDate: string;
  businessName: string;
  businessSlug?: string;
  billingCycle?: string | null;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  gstRatePercent: number;
  totalPaise: number;
  amountPaidPaise: number;
  notes?: string | null;
  lineItems: InvoicePdfLineItem[];
}

function formatInrAscii(paise: number): string {
  const rupees = paise / 100;
  const formatted = new Intl.NumberFormat("en-IN", {
    minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
  // StandardFonts use WinAnsi encoding; prefix "INR " to avoid missing ₹ glyph errors
  return `INR ${formatted}`;
}

function safeText(input: string): string {
  return input.replace(/[^\x20-\x7E]/g, " ");
}

/**
 * Generates a clean, branded QrPulse invoice PDF buffer using pdf-lib (zero native font deps).
 */
export async function generateInvoicePdfBuffer(data: InvoicePdfData): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4 portrait
  const { width, height } = page.getSize();

  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);

  const teal = rgb(15 / 255, 118 / 255, 110 / 255); // #0F766E
  const ink = rgb(15 / 255, 23 / 255, 42 / 255);
  const muted = rgb(100 / 255, 116 / 255, 139 / 255);
  const border = rgb(226 / 255, 232 / 255, 240 / 255);
  const surface = rgb(248 / 255, 250 / 255, 252 / 255);

  const margin = 44;
  let y = height - 48;

  // Header accent band
  page.drawRectangle({ x: 0, y: height - 8, width, height: 8, color: teal });

  // Brand + Title
  page.drawText("QrPulse", { x: margin, y, size: 22, font: fontBold, color: teal });
  page.drawText("QR-First Retention & WhatsApp Marketing", {
    x: margin,
    y: y - 16,
    size: 9,
    font: fontRegular,
    color: muted,
  });

  const label = data.gstRatePercent > 0 ? "TAX INVOICE" : "INVOICE";
  page.drawText(label, { x: width - margin - 130, y, size: 18, font: fontBold, color: ink });
  page.drawText(safeText(data.invoiceNo), {
    x: width - margin - 130,
    y: y - 16,
    size: 10,
    font: fontBold,
    color: teal,
  });

  y -= 48;
  page.drawLine({ start: { x: margin, y }, end: { x: width - margin, y }, thickness: 1, color: border });
  y -= 26;

  // Bill To & Metadata
  page.drawText("BILL TO", { x: margin, y, size: 8, font: fontBold, color: muted });
  page.drawText(safeText(data.businessName), { x: margin, y: y - 15, size: 13, font: fontBold, color: ink });
  if (data.billingCycle) {
    page.drawText(`Billing cycle: ${safeText(data.billingCycle)}`, {
      x: margin,
      y: y - 31,
      size: 9,
      font: fontRegular,
      color: muted,
    });
  }

  const metaX = width - margin - 190;
  const metaRows = [
    ["Status", data.status.replace(/_/g, " ").toUpperCase()],
    ["Issue Date", data.issueDate],
    ["Due Date", data.dueDate],
    ["GST Rate", `${data.gstRatePercent}%`],
  ];
  metaRows.forEach(([k, v], i) => {
    const ry = y - i * 14;
    page.drawText(k, { x: metaX, y: ry, size: 9, font: fontRegular, color: muted });
    page.drawText(safeText(v), { x: metaX + 85, y: ry, size: 9, font: fontBold, color: ink });
  });

  y -= 76;

  // Table header
  page.drawRectangle({ x: margin, y: y - 6, width: width - margin * 2, height: 24, color: surface });
  page.drawLine({ start: { x: margin, y: y - 6 }, end: { x: width - margin, y: y - 6 }, thickness: 1, color: border });
  page.drawText("DESCRIPTION", { x: margin + 8, y: y + 2, size: 8, font: fontBold, color: muted });
  page.drawText("QTY", { x: 335, y: y + 2, size: 8, font: fontBold, color: muted });
  page.drawText("UNIT PRICE", { x: 385, y: y + 2, size: 8, font: fontBold, color: muted });
  page.drawText("AMOUNT", { x: 472, y: y + 2, size: 8, font: fontBold, color: muted });

  y -= 28;

  for (const item of data.lineItems) {
    if (y < 140) break; // Single-page pilot invoice safeguard
    const desc = safeText(item.description).slice(0, 48);
    page.drawText(desc, { x: margin + 8, y, size: 10, font: fontRegular, color: ink });
    page.drawText(safeText(item.itemType.replace(/_/g, " ")), {
      x: margin + 8,
      y: y - 11,
      size: 7.5,
      font: fontRegular,
      color: muted,
    });
    page.drawText(String(item.quantity), { x: 335, y, size: 10, font: fontRegular, color: ink });
    page.drawText(formatInrAscii(item.unitAmountPaise), { x: 385, y, size: 9.5, font: fontRegular, color: ink });
    page.drawText(formatInrAscii(item.lineTotalPaise), { x: 472, y, size: 9.5, font: fontBold, color: ink });
    y -= 26;
    page.drawLine({ start: { x: margin, y: y + 6 }, end: { x: width - margin, y: y + 6 }, thickness: 0.5, color: border });
  }

  y -= 16;

  // Totals block
  const balancePaise = Math.max(0, data.totalPaise - data.amountPaidPaise);
  const totX = 355;
  const valX = 468;

  const totals: Array<[string, string, boolean]> = [
    ["Subtotal", formatInrAscii(data.subtotalPaise), false],
  ];
  if (data.discountPaise > 0) {
    totals.push(["Discount", `- ${formatInrAscii(data.discountPaise)}`, false]);
  }
  totals.push([`GST (${data.gstRatePercent}%)`, formatInrAscii(data.taxPaise), false]);
  totals.push(["Total", formatInrAscii(data.totalPaise), true]);
  if (data.amountPaidPaise > 0) {
    totals.push(["Amount Paid", formatInrAscii(data.amountPaidPaise), false]);
    totals.push(["Balance Due", formatInrAscii(balancePaise), true]);
  }

  for (const [k, v, bold] of totals) {
    if (bold) {
      page.drawRectangle({ x: totX - 8, y: y - 6, width: width - margin - (totX - 8), height: 22, color: surface });
    }
    page.drawText(k, { x: totX, y, size: bold ? 10.5 : 9.5, font: bold ? fontBold : fontRegular, color: bold ? ink : muted });
    page.drawText(v, { x: valX, y, size: bold ? 10.5 : 9.5, font: bold ? fontBold : fontRegular, color: bold ? teal : ink });
    y -= bold ? 28 : 18;
  }

  if (data.notes) {
    y -= 12;
    page.drawText("NOTES", { x: margin, y, size: 8, font: fontBold, color: muted });
    page.drawText(safeText(data.notes).slice(0, 120), {
      x: margin,
      y: y - 14,
      size: 9,
      font: fontRegular,
      color: ink,
    });
  }

  // Footer
  page.drawLine({ start: { x: margin, y: 66 }, end: { x: width - margin, y: 66 }, thickness: 1, color: border });
  page.drawText("Payment modes accepted: Razorpay Payment Link, UPI, NEFT / Bank Transfer (share UTR reference).", {
    x: margin,
    y: 48,
    size: 8.5,
    font: fontRegular,
    color: muted,
  });
  page.drawText("Generated by QrPulse — Custom negotiated contract billing.", {
    x: margin,
    y: 34,
    size: 8,
    font: fontRegular,
    color: muted,
  });

  const pdfBytes = await doc.save();
  return Buffer.from(pdfBytes);
}
