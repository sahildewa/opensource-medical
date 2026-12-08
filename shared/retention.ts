/**
 * Legal retention rules for deleting old pharmacy records. These functions are
 * pure so the same rules run in the API and in the tests.
 *
 * The Schedule H1/H register must be kept for at least 3 years; purchase,
 * sales and return records for at least 2 years.
 */

export const RETENTION_YEARS = {
  scheduleRegister: 3,
  financial: 2,
} as const;

/** Strictest window: nothing at all may be removed inside it. */
export const RETENTION_YEARS_STRICTEST = RETENTION_YEARS.scheduleRegister;

/**
 * The only tables an archive run may delete from. Master data (products,
 * batches, suppliers, customers, users, tax rates) and the stock ledger are
 * deliberately absent: they are never pruned.
 */
export const PURGE_TABLES = [
  "sales",
  "sale_items",
  "payments",
  "sale_returns",
  "sale_return_items",
  "schedule_register_entries",
  "purchases",
  "purchase_items",
  "audit_log",
  "login_events",
] as const;

/** Tables whose rows must survive every archive run. */
export const PROTECTED_TABLES = [
  "products",
  "product_barcodes",
  "batches",
  "stock_movements",
  "suppliers",
  "customers",
  "doctors",
  "users",
  "tax_rates",
  "settings",
  "counters",
] as const;

export const RETENTION_NOTICE =
  "Sales, purchase and return records must be kept for 2 years, and the Schedule H1 register for 3 years.";

export type DateParts = { year: number; month: number; day: number };

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function parseDateOnly(value: string): DateParts | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

/** Whole years subtracted from a calendar date, clamped for 29 February. */
export function subtractYears(date: string, years: number): string {
  const parts = parseDateOnly(date);
  if (!parts) throw new Error(`Invalid date: ${date}`);
  if (!Number.isInteger(years) || years < 0) {
    throw new Error(`Invalid year offset: ${years}`);
  }
  const year = parts.year - years;
  const lastDayOfMonth = new Date(Date.UTC(year, parts.month, 0)).getUTCDate();
  return `${String(year).padStart(4, "0")}-${pad(parts.month)}-${pad(
    Math.min(parts.day, lastDayOfMonth)
  )}`;
}

/** Earliest date that may be purged today, driven by the strictest window. */
export function earliestArchiveDate(today: string): string {
  return subtractYears(today, RETENTION_YEARS_STRICTEST);
}

/**
 * Per-table cutoff. Even if a caller asks for a later date, the returned value
 * can never fall inside that table's retention window.
 */
export function safeCutoff(
  requested: string,
  today: string,
  years: number
): string {
  const floor = subtractYears(today, years);
  return requested < floor ? requested : floor;
}

export type ArchiveValidation =
  | { allowed: true }
  | { allowed: false; reason: string };

/**
 * Gate for a "remove records older than <before>" request.
 * Anything that would touch the retention window is refused outright.
 */
export function validateArchiveRequest(
  before: string,
  today: string
): ArchiveValidation {
  if (!parseDateOnly(today)) {
    return { allowed: false, reason: "Cannot check retention: today's date is invalid." };
  }
  if (!parseDateOnly(before)) {
    return { allowed: false, reason: "Choose a valid date in the form YYYY-MM-DD." };
  }
  if (before >= today) {
    return { allowed: false, reason: "Choose a date before today." };
  }
  const floor = earliestArchiveDate(today);
  if (before > floor) {
    return {
      allowed: false,
      reason: `Blocked by legal retention. ${RETENTION_NOTICE} The earliest date allowed today is ${floor}.`,
    };
  }
  return { allowed: true };
}
