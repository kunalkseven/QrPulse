import crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import request from "supertest";
import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { generateInvoicePdfBuffer } from "./lib/invoice-pdf.js";
import { createRazorpayPaymentLink } from "./lib/razorpay.js";
import { hashPin, signAppToken, verifyPin } from "./middleware/auth.js";

describe("@qrpulse/api", () => {
  const config = loadConfig({
    NODE_ENV: "test",
    RUN_WORKER_INLINE: "false",
    META_APP_SECRET: "test_meta_secret",
    META_WEBHOOK_VERIFY_TOKEN: "test_verify_tok",
    RAZORPAY_WEBHOOK_SECRET: "test_rzp_secret",
    APP_JWT_SECRET: "test-secret-key-at-least-16-chars",
  });

  const makeMockPool = () => ({
    query: vi.fn(async () => ({ rows: [], rowCount: 0 })),
    connect: vi.fn(),
  });

  const makeApp = () =>
    createApp({
      config,
      pool: makeMockPool() as never,
      supabase: { auth: { getUser: vi.fn() } } as never,
      queues: null,
      provider: { mode: "mock" } as never,
    });

  it("responds healthy on /health", async () => {
    const res = await request(makeApp()).get("/health");
    expect(res.status).toBe(200);
    expect(res.body.service).toBe("qrpulse-api");
    expect(res.body.providerMode).toBe("mock");
  });

  it("verifies Meta webhook challenge with timing-safe compare", async () => {
    const app = makeApp();
    const ok = await request(app).get(
      "/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=test_verify_tok&hub.challenge=12345"
    );
    expect(ok.status).toBe(200);
    expect(ok.text).toBe("12345");

    const bad = await request(app).get(
      "/webhooks/whatsapp?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=12345"
    );
    expect(bad.status).toBe(403);
  });

  it("rejects invalid HMAC signatures on Meta & Razorpay webhooks", async () => {
    const app = makeApp();
    const payload = { entry: [] };
    const badMeta = await request(app)
      .post("/webhooks/whatsapp")
      .set("x-hub-signature-256", "sha256=invalid")
      .send(payload);
    expect(badMeta.status).toBe(401);

    const raw = JSON.stringify(payload);
    const validSig = `sha256=${crypto.createHmac("sha256", "test_meta_secret").update(raw).digest("hex")}`;
    const okMeta = await request(app)
      .post("/webhooks/whatsapp")
      .set("Content-Type", "application/json")
      .set("x-hub-signature-256", validSig)
      .send(raw);
    expect(okMeta.status).toBe(200);

    const badRzp = await request(app)
      .post("/webhooks/razorpay")
      .set("x-razorpay-signature", "bad")
      .send({ event: "payment.captured" });
    expect(badRzp.status).toBe(401);
  });

  it("blocks unauthenticated access to tenant and admin endpoints", async () => {
    const app = makeApp();
    expect((await request(app).get("/api/v1/tenant/customers")).status).toBe(401);
    expect((await request(app).get("/api/v1/admin/overview")).status).toBe(401);
  });

  it("hashes/verifies Cashier PIN and blocks Cashier token from admin routes", async () => {
    const hashed = hashPin("2580");
    expect(verifyPin("2580", hashed)).toBe(true);
    expect(verifyPin("9999", hashed)).toBe(false);

    const cashierToken = signAppToken(
      { kind: "cashier_pin", userId: "u1", businessId: "b1" },
      config.APP_JWT_SECRET,
      600
    );
    const app = makeApp();
    const adminAttempt = await request(app)
      .get("/api/v1/admin/overview")
      .set("Authorization", `Bearer ${cashierToken}`);
    expect(adminAttempt.status).toBe(403);
  });

  it("blocks unauthenticated campaign & invoice endpoints and generates valid GST PDFs", async () => {
    const app = makeApp();
    expect((await request(app).post("/api/v1/tenant/campaigns").send({ name: "Test" })).status).toBe(401);
    expect((await request(app).get("/api/v1/admin/invoices")).status).toBe(401);

    const pdf = await generateInvoicePdfBuffer({
      invoiceNo: "QRP-2026-0001",
      status: "sent",
      issueDate: "2026-12-19",
      dueDate: "2026-12-31",
      businessName: "The Coffee Corner ☕",
      billingCycle: "monthly",
      subtotalPaise: 1_200_000,
      discountPaise: 0,
      taxPaise: 216_000,
      gstRatePercent: 18,
      totalPaise: 1_416_000,
      amountPaidPaise: 0,
      notes: "Custom negotiated ₹7,000 setup + ₹5,000/mo retainer",
      lineItems: [
        { description: "Setup & Onboarding", itemType: "setup", quantity: 1, unitAmountPaise: 700_000, lineTotalPaise: 700_000 },
        { description: "Monthly Managed Retainer", itemType: "retainer", quantity: 1, unitAmountPaise: 500_000, lineTotalPaise: 500_000 },
      ],
    });
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdf.byteLength).toBeGreaterThan(1000);

    // Phase 5 auth checks & mock Razorpay link fallback
    expect((await request(app).post("/api/v1/tenant/templates/sync")).status).toBe(401);
    expect((await request(app).get("/api/v1/tenant/service-requests")).status).toBe(401);
    expect((await request(app).get("/api/v1/admin/service-requests")).status).toBe(401);
    expect((await request(app).post("/api/v1/tenant/invoices/inv-1/pay-link")).status).toBe(401);
    expect((await request(app).get("/api/v1/admin/whatsapp/platform-status")).status).toBe(401);
    expect((await request(app).put("/api/v1/admin/businesses/biz-1/whatsapp").send({ mode: "platform_shared" })).status).toBe(401);

    const mockLink = await createRazorpayPaymentLink({
      amountPaise: 1_416_000,
      invoiceNo: "QRP-2026-0001",
      businessName: "The Coffee Corner",
      description: "Setup + Retainer",
      callbackUrl: "http://localhost:3000",
    });
    expect(mockLink.mode).toBe("mock");
    expect(mockLink.paymentLinkId).toBe("plink_mock_qrp_2026_0001");
    expect(mockLink.shortUrl).toContain("QRP-2026-0001");
  });
});
