/**
 * Sales period totals for the dashboard.
 *
 * The ranges are derived from the shop's today (todayInShop), so the caller
 * decides "today" and these functions only do calendar arithmetic.
 *
 * Only bills whose status is still 'completed' are counted. Cancelling a bill
 * sets the status on the same row and never writes an offsetting sale, so a
 * cancelled bill drops out of the live sum and is never folded into the
 * archived daily totals either: it cannot be counted twice.
 */

export type SalesRange = { from: string; to: string };

export type PeriodTotals = {
  bills: number;
  totalPaise: number;
  taxPaise: number;
};

export type PeriodTotalsRow = {
  bills: number | null;
  total_paise: number | null;
  tax_paise: number | null;
};

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

function dayTime(value: string): number {
  const match = ISO_DAY.exec(value.trim());
  if (!match) throw new Error(`Invalid date: ${value}`);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const time = Date.UTC(year, month - 1, day);
  const probe = new Date(time);
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    throw new Error(`Invalid date: ${value}`);
  }
  return time;
}

/** The last 7 days including today. */
export function lastSevenDays(today: string): SalesRange {
  const time = dayTime(today);
  return {
    from: new Date(time - 6 * DAY_MS).toISOString().slice(0, 10),
    to: new Date(time).toISOString().slice(0, 10),
  };
}

/** The first of the month through today. */
export function monthToDate(today: string): SalesRange {
  const time = dayTime(today);
  return {
    from: `${new Date(time).toISOString().slice(0, 8)}01`,
    to: new Date(time).toISOString().slice(0, 10),
  };
}

/**
 * Bills and money for one date range: live bills plus the totals archived for
 * older days. Twelve binds, i.e. from/to repeated for each metric.
 */
export const SALES_PERIOD_SQL = `
  SELECT
    (SELECT COUNT(*) FROM sales
     WHERE status = 'completed' AND substr(created_at, 1, 10) BETWEEN ? AND ?)
    + COALESCE((SELECT SUM(bills) FROM sales_daily_totals
                WHERE day BETWEEN ? AND ?), 0) AS bills,
    (SELECT COALESCE(SUM(total_paise), 0) FROM sales
     WHERE status = 'completed' AND substr(created_at, 1, 10) BETWEEN ? AND ?)
    + COALESCE((SELECT SUM(total_paise) FROM sales_daily_totals
                WHERE day BETWEEN ? AND ?), 0) AS total_paise,
    (SELECT COALESCE(SUM(tax_paise), 0) FROM sales
     WHERE status = 'completed' AND substr(created_at, 1, 10) BETWEEN ? AND ?)
    + COALESCE((SELECT SUM(tax_paise) FROM sales_daily_totals
                WHERE day BETWEEN ? AND ?), 0) AS tax_paise
`;

export function periodBinds(range: SalesRange): string[] {
  const pair = [range.from, range.to];
  return [...pair, ...pair, ...pair, ...pair, ...pair, ...pair];
}

export function periodTotals(row: PeriodTotalsRow | null): PeriodTotals {
  return {
    bills: row?.bills ?? 0,
    totalPaise: row?.total_paise ?? 0,
    taxPaise: row?.tax_paise ?? 0,
  };
}

/**
 * Money on the dashboard is for the shop owner only. Pharmacists and cashiers
 * keep the stock, expiry and credit figures, but no sales totals.
 */
export function canSeeSales(role: string): boolean {
  return role === "admin";
}

export const SALES_FIELDS = [
  "bills",
  "totalPaise",
  "taxPaise",
  "salesWeek",
  "salesMonth",
] as const;

/**
 * Removes the sales totals from a dashboard payload for a role that may not see
 * them. The endpoint uses this so hiding the cards in the UI is not the only
 * guard.
 */
export function salesForRole<T extends Record<string, unknown>>(
  dashboard: T,
  role: string
): Partial<T> {
  if (canSeeSales(role)) return dashboard;
  const copy: Record<string, unknown> = { ...dashboard };
  for (const field of SALES_FIELDS) delete copy[field];
  return copy as Partial<T>;
}
