/**
 * Scheduling, leap-year birthday, quiet-hours, cooldown & idempotency helpers.
 */

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Maps Feb 29 birthdays to Feb 28 in non-leap years so customers aren't skipped.
 */
export function resolveBirthdayForYear(dobMonth: number, dobDay: number, year: number): { month: number; day: number } {
  if (dobMonth === 2 && dobDay === 29 && !isLeapYear(year)) {
    return { month: 2, day: 28 };
  }
  return { month: dobMonth, day: dobDay };
}

function parseMinutes(hhmm: string): number {
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr ?? 0);
  const m = Number(mStr ?? 0);
  return h * 60 + m;
}

/**
 * Checks whether a local HH:mm time falls inside quiet hours (supports overnight windows like 20:30 -> 10:00).
 */
export function isInQuietHours(localHhmm: string, quietStart = "20:30", quietEnd = "10:00"): boolean {
  const now = parseMinutes(localHhmm);
  const start = parseMinutes(quietStart);
  const end = parseMinutes(quietEnd);
  if (start === end) return false;
  if (start > end) {
    return now >= start || now < end;
  }
  return now >= start && now < end;
}

/**
 * Returns delay in milliseconds until quiet hours end in the given local HH:mm time.
 */
export function getQuietHoursDelayMs(localHhmm: string, quietStart = "20:30", quietEnd = "10:00"): number {
  if (!isInQuietHours(localHhmm, quietStart, quietEnd)) return 0;
  const now = parseMinutes(localHhmm);
  const end = parseMinutes(quietEnd);
  const diffMinutes = end > now ? end - now : 24 * 60 - now + end;
  return diffMinutes * 60 * 1000;
}

export function isWithinPromoCooldown(lastPromoSentAt: Date | null, cooldownDays: number, now = new Date()): boolean {
  if (!lastPromoSentAt || cooldownDays <= 0) return false;
  const elapsedMs = now.getTime() - lastPromoSentAt.getTime();
  return elapsedMs < cooldownDays * 24 * 60 * 60 * 1000;
}

export function isUnengagedForSunset(
  lastEngagedAt: Date | null,
  createdAt: Date,
  sunsetAfterDays: number,
  now = new Date()
): boolean {
  if (sunsetAfterDays <= 0) return false;
  const anchor = lastEngagedAt ?? createdAt;
  const elapsedMs = now.getTime() - anchor.getTime();
  return elapsedMs >= sunsetAfterDays * 24 * 60 * 60 * 1000;
}

export function buildIdempotencyKey(parts: {
  kind: "welcome" | "birthday" | "anniversary" | "weekly" | "inactive" | "campaign" | "digest";
  businessId: string;
  recipientId: string;
  windowKey: string;
}): string {
  return `${parts.kind}:${parts.businessId}:${parts.recipientId}:${parts.windowKey}`;
}

export function getLocalHhmm(date: Date, timeZone = "Asia/Kolkata"): string {
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return formatter.format(date);
}

export interface LocalDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ... 6 = Saturday
  hour: number; // 0-23
  minute: number; // 0-59
  hhmm: string;
  isoDate: string; // YYYY-MM-DD
  isoWeekKey: string; // YYYY-Www
}

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

/**
 * Computes timezone-accurate local calendar parts for schedulers (birthday, weekly cron, owner digest).
 */
export function getLocalDateParts(date: Date, timeZone = "Asia/Kolkata"): LocalDateParts {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  const year = Number(pick("year"));
  const month = Number(pick("month"));
  const day = Number(pick("day"));
  const weekdayStr = pick("weekday");
  const dayOfWeek = WEEKDAY_MAP[weekdayStr] ?? 0;
  const rawHour = Number(pick("hour"));
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(pick("minute"));
  const mm = String(month).padStart(2, "0");
  const dd = String(day).padStart(2, "0");
  const hh = String(hour).padStart(2, "0");
  const min = String(minute).padStart(2, "0");

  // Compute ISO week key from local calendar date in UTC to avoid DST shifts
  const utc = new Date(Date.UTC(year, month - 1, day));
  const isoDay = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - isoDay);
  const yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  const isoWeekKey = `${utc.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;

  return {
    year,
    month,
    day,
    dayOfWeek,
    hour,
    minute,
    hhmm: `${hh}:${min}`,
    isoDate: `${year}-${mm}-${dd}`,
    isoWeekKey,
  };
}

/**
 * Checks whether today (in business-local calendar) matches `dobMonth`/`dobDay` shifted by `offsetDays`.
 * Examples:
 *  - offsetDays = -7 -> triggers 7 days BEFORE the birthday
 *  - offsetDays = 0  -> triggers ON the birthday
 *  - offsetDays = +3 -> triggers 3 days AFTER the birthday
 * Handles Feb 29 -> Feb 28 mapping in non-leap years and Dec/Jan year rollover cleanly.
 */
export function matchesRecurringDateOffset(params: {
  month: number;
  day: number;
  localYear: number;
  localMonth: number;
  localDay: number;
  offsetDays: number;
}): boolean {
  const targetUtcMs = Date.UTC(params.localYear, params.localMonth - 1, params.localDay);
  // Check adjacent years too so Dec/Jan crossings (e.g. Jan 2 birthday with -7d offset) work accurately
  for (const candidateYear of [params.localYear - 1, params.localYear, params.localYear + 1]) {
    const resolved = resolveBirthdayForYear(params.month, params.day, candidateYear);
    const eventUtcMs = Date.UTC(candidateYear, resolved.month - 1, resolved.day);
    const triggerUtcMs = eventUtcMs + params.offsetDays * 86_400_000;
    if (triggerUtcMs === targetUtcMs) return true;
  }
  return false;
}
