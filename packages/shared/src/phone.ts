/**
 * Phone normalization utilities for E.164 (storage) and wa_id (Meta webhook digits-only).
 * Defaults bare 10-digit Indian mobile numbers (6-9 prefix) to +91.
 */
export function normalizePhone(raw: string, defaultCountryCode = "91"): {
  phoneE164: string;
  waId: string;
} {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");

  if (!digits) {
    throw new Error("Phone number is required");
  }

  let normalizedDigits: string;
  if (hasPlus) {
    normalizedDigits = digits;
  } else if (digits.length === 10 && defaultCountryCode === "91" && /^[6-9]/.test(digits)) {
    normalizedDigits = `91${digits}`;
  } else if (digits.length === 11 && digits.startsWith("0") && defaultCountryCode === "91") {
    normalizedDigits = `91${digits.slice(1)}`;
  } else if (digits.length >= 11 && digits.length <= 15) {
    normalizedDigits = digits;
  } else {
    throw new Error("Enter a valid WhatsApp phone number with country code");
  }

  if (normalizedDigits.length < 10 || normalizedDigits.length > 15) {
    throw new Error("Phone number length must be between 10 and 15 digits");
  }

  return {
    phoneE164: `+${normalizedDigits}`,
    waId: normalizedDigits,
  };
}

export function isValidPhone(raw: string): boolean {
  try {
    normalizePhone(raw);
    return true;
  } catch {
    return false;
  }
}

export function generateCouponCode(prefix = "QR", randomBytesHex?: string): string {
  const cleanPrefix = prefix.replace(/[^A-Z0-9]/gi, "").toUpperCase().slice(0, 6) || "QR";
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // avoids 0/O/1/I ambiguity at cashier desk
  const seed =
    randomBytesHex ??
    Array.from({ length: 10 }, () => Math.floor(Math.random() * 256).toString(16).padStart(2, "0")).join("");

  let suffix = "";
  for (let i = 0; i < 5; i++) {
    const byte = parseInt(seed.slice(i * 2, i * 2 + 2), 16) || 0;
    suffix += alphabet[byte % alphabet.length];
  }
  return `${cleanPrefix}-${suffix}`;
}
