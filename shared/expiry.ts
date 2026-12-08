/**
 * Expiry rules:
 * - Medicines with a printed month expiry are valid through the LAST day of
 *   that month. `2027-08` becomes `2027-08-31`.
 * - Stored expiry is always an ISO date string (YYYY-MM-DD).
 * - A batch is sellable while expiry >= today (it is still valid on its last
 *   day) and is expired once expiry < today.
 */

export class ExpiryError extends Error {}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_MONTH = /^(\d{4})-(\d{2})$/;
const SLASH_MONTH = /^(\d{1,2})\/(\d{4})$/;
const DASH_MONTH = /^(\d{1,2})-(\d{4})$/;

export function lastDayOfMonth(year: number, month: number): number {
  if (!Number.isInteger(year) || !Number.isInteger(month)) {
    throw new ExpiryError("Invalid year or month");
  }
  if (month < 1 || month > 12) throw new ExpiryError("Month must be 01-12");
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function iso(year: number, month: number, day: number): string {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) {
    throw new ExpiryError("Expiry year is out of range");
  }
  if (month < 1 || month > 12) throw new ExpiryError("Expiry month is invalid");
  const maxDay = lastDayOfMonth(year, month);
  if (day < 1 || day > maxDay) throw new ExpiryError("Expiry day is invalid");
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Parse what a user or scanner gives us into a stored ISO expiry date.
 * Accepts YYYY-MM, YYYY-MM-DD, MM/YYYY, MM-YYYY and YYMMDD (GS1 style).
 */
export function parseExpiry(input: string): string {
  const value = input.trim();
  if (!value) throw new ExpiryError("Expiry is required");

  let match = value.match(ISO_DATE);
  if (match) return iso(Number(match[1]), Number(match[2]), Number(match[3]));

  match = value.match(ISO_MONTH);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    return iso(year, month, lastDayOfMonth(year, month));
  }

  match = value.match(SLASH_MONTH) ?? value.match(DASH_MONTH);
  if (match) {
    const month = Number(match[1]);
    const year = Number(match[2]);
    return iso(year, month, lastDayOfMonth(year, month));
  }

  match = value.match(/^(\d{2})(\d{2})(\d{2})$/);
  if (match) {
    const year = 2000 + Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    return iso(year, month, day);
  }

  throw new ExpiryError(`Unrecognised expiry "${input}" (use YYYY-MM or YYYY-MM-DD)`);
}

export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function isExpired(expiry: string, today: string = todayIso()): boolean {
  return expiry < today;
}

export function isSellable(expiry: string, today: string = todayIso()): boolean {
  return expiry >= today;
}

export function daysUntil(expiry: string, today: string = todayIso()): number {
  const from = Date.parse(`${today}T00:00:00Z`);
  const to = Date.parse(`${expiry}T00:00:00Z`);
  return Math.round((to - from) / 86_400_000);
}

export type ExpiryStatus = "expired" | "critical" | "warning" | "ok";

/** 0-30 days left (or already expired) is critical; 31-90 is warning. */
export function expiryStatus(
  expiry: string,
  today: string = todayIso()
): ExpiryStatus {
  if (isExpired(expiry, today)) return "expired";
  const days = daysUntil(expiry, today);
  if (days <= 30) return "critical";
  if (days <= 90) return "warning";
  return "ok";
}
