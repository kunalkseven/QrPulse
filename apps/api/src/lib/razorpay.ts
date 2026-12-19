export interface CreatePaymentLinkInput {
  keyId?: string;
  keySecret?: string;
  amountPaise: number;
  invoiceNo: string;
  businessName: string;
  description: string;
  callbackUrl?: string;
}

export interface CreatePaymentLinkResult {
  paymentLinkId: string;
  shortUrl: string;
  mode: "live" | "mock";
}

/**
 * Creates a Razorpay Payment Link for a custom QrPulse invoice.
 * Falls back cleanly to a deterministic mock link when RAZORPAY_KEY_ID/SECRET are not set
 * so pilot sales demos never block on live payment gateway credentials.
 */
export async function createRazorpayPaymentLink(input: CreatePaymentLinkInput): Promise<CreatePaymentLinkResult> {
  if (!input.keyId || !input.keySecret) {
    const slug = encodeURIComponent(input.invoiceNo);
    return {
      paymentLinkId: `plink_mock_${input.invoiceNo.toLowerCase().replace(/[^a-z0-9]/g, "_")}`,
      shortUrl: `${input.callbackUrl ?? "http://localhost:3000"}/dashboard?invoice=${slug}&mockPay=1`,
      mode: "mock",
    };
  }

  const authHeader = `Basic ${Buffer.from(`${input.keyId}:${input.keySecret}`).toString("base64")}`;
  const response = await fetch("https://api.razorpay.com/v1/payment_links", {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: Math.max(100, Math.round(input.amountPaise)), // Razorpay minimum = ₹1 (100 paise)
      currency: "INR",
      accept_partial: true,
      description: `${input.invoiceNo} — ${input.description}`.slice(0, 200),
      reference_id: input.invoiceNo,
      notes: {
        invoice_no: input.invoiceNo,
        business_name: input.businessName,
      },
      callback_url: input.callbackUrl ? `${input.callbackUrl}/dashboard?paid=${encodeURIComponent(input.invoiceNo)}` : undefined,
      callback_method: input.callbackUrl ? "get" : undefined,
    }),
  });

  const data = (await response.json().catch(() => ({}))) as {
    id?: string;
    short_url?: string;
    error?: { description?: string };
  };
  if (!response.ok || !data.id || !data.short_url) {
    throw new Error(data.error?.description ?? `Razorpay Payment Link failed (${response.status})`);
  }

  return {
    paymentLinkId: data.id,
    shortUrl: data.short_url,
    mode: "live",
  };
}
