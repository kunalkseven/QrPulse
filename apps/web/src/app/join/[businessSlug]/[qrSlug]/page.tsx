"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, Gift, MessageCircle } from "lucide-react";
import { PoweredByFooter } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge, Input, Label } from "@/components/ui/controls";
import { apiFetch } from "@/lib/api";

interface JoinConfig {
  businessName: string;
  branchName: string;
  primaryColor: string;
  offerHeadline: string;
  privacyPolicyUrl: string | null;
  mode: "web_form" | "whatsapp_first";
  whatsappJoinUrl: string | null;
  consentWording: string;
}

export default function QrJoinPage() {
  const params = useParams<{ businessSlug: string; qrSlug: string }>();
  const businessSlug = params.businessSlug;
  const qrSlug = params.qrSlug;

  const [config, setConfig] = useState<JoinConfig>({
    businessName: businessSlug.replace(/-/g, " ").replace(/\b\w/g, (m) => m.toUpperCase()),
    branchName: "Main Branch",
    primaryColor: "#0F766E",
    offerHeadline: "Get 10% OFF your next visit",
    privacyPolicyUrl: null,
    mode: "web_form",
    whatsappJoinUrl: null,
    consentWording:
      "I agree to receive promotional WhatsApp messages, offers, birthday rewards, and updates. I can unsubscribe anytime by replying STOP.",
  });

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [consentChecked, setConsentChecked] = useState(false); // MUST start unchecked (DPDP)
  const [showGranular, setShowGranular] = useState(false);
  const [prefs, setPrefs] = useState({
    offers: true,
    birthday: true,
    anniversary: false,
    newLaunches: true,
    weeklyUpdates: true,
  });

  const [couponCode, setCouponCode] = useState<string | null>(null);
  const [profileToken, setProfileToken] = useState<string | null>(null);
  const [dob, setDob] = useState("");
  const [anniversary, setAnniversary] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    apiFetch<JoinConfig>(`/public/join/${businessSlug}/${qrSlug}`)
      .then(setConfig)
      .catch(() => {
        // Keep preview fallback when running frontend standalone without API/DB
      });
  }, [businessSlug, qrSlug]);

  const submitStep1 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!consentChecked) {
      setErrorMsg("Please tick the WhatsApp consent box to claim your reward.");
      return;
    }
    setStatus("loading");
    setErrorMsg("");
    try {
      const res = await apiFetch<{
        coupon: { code: string } | null;
        profileToken: string;
      }>(`/public/join/${businessSlug}/${qrSlug}`, {
        method: "POST",
        body: JSON.stringify({
          name,
          phone,
          consentAccepted: true,
          preferences: prefs,
        }),
      });
      setCouponCode(res.coupon?.code ?? "ALREADY-CLAIMED");
      setProfileToken(res.profileToken);
      setStep(2);
      setStatus("idle");
    } catch (err) {
      setStatus("error");
      setErrorMsg(err instanceof Error ? err.message : "Unable to submit. Please try again.");
    }
  };

  const submitStep2 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileToken) {
      setStep(3);
      return;
    }
    setStatus("loading");
    try {
      await apiFetch(`/public/join/profile/${profileToken}`, {
        method: "PATCH",
        body: JSON.stringify({
          dob: dob || null,
          anniversary: anniversary || null,
        }),
      });
      setStep(3);
    } catch {
      setStep(3);
    } finally {
      setStatus("idle");
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-8">
      <Card className="overflow-hidden border-primary/20 shadow-lg">
        <div className="h-2 w-full" style={{ backgroundColor: config.primaryColor }} />
        <CardHeader className="text-center">
          <Badge variant="success" className="mx-auto mb-2 w-fit">{config.branchName}</Badge>
          <CardTitle className="text-2xl">{config.businessName}</CardTitle>
          <CardDescription className="text-base font-medium text-foreground">
            {config.offerHeadline}
          </CardDescription>
        </CardHeader>

        <CardContent>
          {step === 1 && (
            <form onSubmit={submitStep1} className="space-y-4">
              {config.whatsappJoinUrl && (
                <a
                  href={config.whatsappJoinUrl}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700"
                >
                  <MessageCircle className="h-4 w-4" /> Join Instantly on WhatsApp
                </a>
              )}

              <div>
                <Label htmlFor="custName">Your Name</Label>
                <Input
                  id="custName"
                  required
                  placeholder="Enter your name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="mt-1"
                />
              </div>

              <div>
                <Label htmlFor="custPhone">WhatsApp Number</Label>
                <Input
                  id="custPhone"
                  type="tel"
                  required
                  placeholder="+91 98765 43210"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1"
                />
              </div>

              <div className="rounded-xl border bg-muted/40 p-3">
                <label className="flex cursor-pointer items-start gap-2.5 text-xs leading-relaxed text-foreground">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                  <span>{config.consentWording}</span>
                </label>

                <button
                  type="button"
                  onClick={() => setShowGranular((v) => !v)}
                  className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary"
                >
                  Customize preferences <ChevronDown className="h-3.5 w-3.5" />
                </button>

                {showGranular && (
                  <div className="mt-2 grid grid-cols-2 gap-2 border-t pt-2 text-xs">
                    {(
                      [
                        ["offers", "Offers & Deals"],
                        ["birthday", "Birthday Treats"],
                        ["newLaunches", "New Launches"],
                        ["weeklyUpdates", "Weekly Specials"],
                      ] as const
                    ).map(([key, label]) => (
                      <label key={key} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={prefs[key]}
                          onChange={(e) => setPrefs({ ...prefs, [key]: e.target.checked })}
                          className="accent-teal-700"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {errorMsg && <p className="text-xs font-medium text-red-600">{errorMsg}</p>}

              <Button type="submit" size="lg" className="w-full gap-2" disabled={status === "loading"}>
                <Gift className="h-4 w-4" />
                {status === "loading" ? "Claiming..." : "Claim My Reward"}
              </Button>
            </form>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-50 p-4 text-center">
                <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600" />
                <p className="mt-2 text-sm font-semibold text-emerald-900">Reward unlocked!</p>
                <p className="mt-1 font-mono text-2xl font-extrabold tracking-wider text-emerald-700">
                  {couponCode}
                </p>
                <p className="mt-1 text-xs text-emerald-800">Show this code at the counter to redeem.</p>
              </div>

              <form onSubmit={submitStep2} className="space-y-3 border-t pt-4">
                <p className="text-center text-sm font-semibold">
                  Want a FREE birthday treat? Add your date in 2 taps:
                </p>
                <div>
                  <Label htmlFor="dob">Birthday (optional)</Label>
                  <Input id="dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} className="mt-1" />
                </div>
                <div>
                  <Label htmlFor="anniv">Anniversary (optional)</Label>
                  <Input
                    id="anniv"
                    type="date"
                    value={anniversary}
                    onChange={(e) => setAnniversary(e.target.value)}
                    className="mt-1"
                  />
                </div>
                <div className="flex gap-2">
                  <Button type="submit" className="flex-1" disabled={status === "loading"}>
                    Save Dates
                  </Button>
                  <Button type="button" variant="outline" onClick={() => setStep(3)}>
                    Skip
                  </Button>
                </div>
              </form>
            </div>
          )}

          {step === 3 && (
            <div className="py-4 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
              <p className="mt-3 text-lg font-bold">You&apos;re all set!</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Watch your WhatsApp for your welcome reward ({couponCode}) and future treats from {config.businessName}.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
      <PoweredByFooter />
    </div>
  );
}
