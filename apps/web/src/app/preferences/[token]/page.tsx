"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { PoweredByFooter } from "@/components/brand-logo";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { apiFetch } from "@/lib/api";

export default function PreferencesPage() {
  const { token } = useParams<{ token: string }>();
  const [businessName, setBusinessName] = useState("QrPulse Partner");
  const [prefs, setPrefs] = useState({
    offers: true,
    birthday: true,
    anniversary: false,
    newLaunches: true,
    weeklyUpdates: true,
  });
  const [message, setMessage] = useState("");

  useEffect(() => {
    apiFetch<{
      business_name: string;
      pref_offers: boolean;
      pref_birthday: boolean;
      pref_anniversary: boolean;
      pref_new_launches: boolean;
      pref_weekly_updates: boolean;
    }>(`/public/preferences/${token}`)
      .then((d) => {
        setBusinessName(d.business_name);
        setPrefs({
          offers: d.pref_offers,
          birthday: d.pref_birthday,
          anniversary: d.pref_anniversary,
          newLaunches: d.pref_new_launches,
          weeklyUpdates: d.pref_weekly_updates,
        });
      })
      .catch(() => {});
  }, [token]);

  const save = async (optedOutAll = false) => {
    try {
      await apiFetch(`/public/preferences/${token}`, {
        method: "PATCH",
        body: JSON.stringify(optedOutAll ? { optedOutAll: true } : prefs),
      });
      setMessage(optedOutAll ? "You have been unsubscribed from all WhatsApp promotions." : "Preferences saved.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Could not update preferences");
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-8">
      <Card>
        <CardHeader className="text-center">
          <ShieldCheck className="mx-auto h-8 w-8 text-primary" />
          <CardTitle className="mt-2">WhatsApp Preferences</CardTitle>
          <CardDescription>{businessName}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {(
            [
              ["offers", "Special offers & coupons"],
              ["birthday", "Birthday rewards"],
              ["anniversary", "Anniversary rewards"],
              ["newLaunches", "New menu / product launches"],
              ["weeklyUpdates", "Weekly specials"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center justify-between rounded-lg border p-3 text-sm">
              <span>{label}</span>
              <input
                type="checkbox"
                checked={prefs[key]}
                onChange={(e) => setPrefs({ ...prefs, [key]: e.target.checked })}
                className="h-4 w-4 accent-teal-700"
              />
            </label>
          ))}
          <Button className="w-full" onClick={() => save(false)}>Save Preferences</Button>
          <Button variant="destructive" className="w-full" onClick={() => save(true)}>
            Unsubscribe From All Messages
          </Button>
          {message && <p className="text-center text-sm font-medium text-primary">{message}</p>}
        </CardContent>
      </Card>
      <PoweredByFooter />
    </div>
  );
}
