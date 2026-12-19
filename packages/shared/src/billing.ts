/**
 * Paise-safe invoice math for QrPulse custom negotiated contracts & invoicing.
 * Zero hardcoded pricing tiers — all amounts come dynamically from the DB.
 */

export interface InvoiceLineInput {
  quantity: number;
  unitAmountPaise: number;
}

export interface InvoiceTotals {
  subtotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
}

export function calculateInvoiceTotals(params: {
  items: InvoiceLineInput[];
  discountPaise?: number;
  gstRatePercent?: number; // e.g. 18 for 18% GST, or 0 for non-GST
}): InvoiceTotals {
  const subtotalPaise = params.items.reduce((sum, item) => {
    const qty = Math.max(0, item.quantity);
    const unit = Math.max(0, Math.round(item.unitAmountPaise));
    return sum + Math.round(qty * unit);
  }, 0);

  const discountPaise = Math.min(subtotalPaise, Math.max(0, Math.round(params.discountPaise ?? 0)));
  const taxablePaise = subtotalPaise - discountPaise;
  const gstRate = Math.max(0, params.gstRatePercent ?? 0);
  const taxPaise = Math.round((taxablePaise * gstRate) / 100);
  const totalPaise = taxablePaise + taxPaise;

  return { subtotalPaise, discountPaise, taxablePaise, taxPaise, totalPaise };
}

export function formatInrFromPaise(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: rupees % 1 === 0 ? 0 : 2,
  }).format(rupees);
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}
