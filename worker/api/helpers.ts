import { HTTPException } from "hono/http-exception";
import type { Context } from "hono";
import { ExpiryError, parseExpiry } from "../../shared/expiry";
import type { AppEnv, SessionUser } from "../env";

export type ContentfulStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429 | 500 | 503;

/** Business timezone for "today" and expiry cutoff. The target market is India. */
export const SHOP_UTC_OFFSET_MINUTES = 330;

export function bad(message: string, status: ContentfulStatus = 400): never {
  throw new HTTPException(status, { message });
}

export async function readJson<T>(c: Context<AppEnv>): Promise<T> {
  try {
    return (await c.req.json()) as T;
  } catch {
    return bad("Invalid JSON body");
  }
}

export function asInt(
  value: unknown,
  field: string,
  options: { min?: number; max?: number } = {}
): number {
  const numeric =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof numeric !== "number" || !Number.isFinite(numeric) || !Number.isInteger(numeric)) {
    bad(`${field} must be a whole number`);
  }
  const min = options.min ?? Number.MIN_SAFE_INTEGER;
  const max = options.max ?? Number.MAX_SAFE_INTEGER;
  if (numeric < min) bad(`${field} must be at least ${min}`);
  if (numeric > max) bad(`${field} must be at most ${max}`);
  return numeric;
}

export function asMoney(value: unknown, field: string): number {
  return asInt(value, field, { min: 0, max: 100_000_000 });
}

export function asString(
  value: unknown,
  field: string,
  options: { min?: number; max?: number } = {}
): string {
  if (typeof value !== "string") bad(`${field} is required`);
  const trimmed = value.trim();
  const min = options.min ?? 1;
  const max = options.max ?? 200;
  if (trimmed.length < min) bad(`${field} is required`);
  if (trimmed.length > max) bad(`${field} is too long (max ${max})`);
  return trimmed;
}

export function optionalString(
  value: unknown,
  field: string,
  max = 300
): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") bad(`${field} must be text`);
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > max) bad(`${field} is too long (max ${max})`);
  return trimmed;
}

export function asArray<T>(value: unknown, field: string, max = 100): T[] {
  if (!Array.isArray(value)) bad(`${field} must be a list`);
  if (value.length === 0) bad(`${field} cannot be empty`);
  if (value.length > max) bad(`${field} has too many entries (max ${max})`);
  return value as T[];
}

export function todayInShop(now: Date = new Date()): string {
  return new Date(now.getTime() + SHOP_UTC_OFFSET_MINUTES * 60_000)
    .toISOString()
    .slice(0, 10);
}

export function normaliseExpiry(input: unknown): string {
  const value = asString(input, "Expiry", { max: 20 });
  try {
    return parseExpiry(value);
  } catch (error) {
    if (error instanceof ExpiryError) bad(error.message);
    throw error;
  }
}

export function actor(c: Context<AppEnv>): SessionUser {
  return c.get("user");
}

export function isUniqueViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("UNIQUE constraint failed");
}

export function isConstraintViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("CHECK constraint failed");
}

export function isExpiredBatchViolation(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("EXPIRED_BATCH");
}

/* ------------------------------------------------------------------ data */

export type ProductInfo = {
  id: number;
  name: string;
  pack_size: number;
  unit_label: string;
  schedule: "NONE" | "H" | "H1" | "X";
  tax_rate_id: number | null;
  reorder_level_base: number;
  rate_bps: number;
};

export type LotInfo = {
  batch_id: number;
  product_id: number;
  batch_no: string;
  expiry: string;
  qty_on_hand_base: number;
  mrp_paise_per_pack: number;
};

export async function loadProductInfos(
  db: D1Database,
  ids: number[]
): Promise<ProductInfo[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(",");
  const result = await db
    .prepare(
      `SELECT p.id, p.name, p.pack_size, p.unit_label, p.schedule, p.tax_rate_id,
              p.reorder_level_base, COALESCE(t.rate_bps, 0) AS rate_bps
       FROM products p LEFT JOIN tax_rates t ON t.id = p.tax_rate_id
       WHERE p.id IN (${placeholders}) AND p.is_active = 1`
    )
    .bind(...ids)
    .all<ProductInfo>();
  return result.results;
}

export async function loadLots(db: D1Database, ids: number[]): Promise<LotInfo[]> {
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => "?").join(",");
  const result = await db
    .prepare(
      `SELECT id AS batch_id, product_id, batch_no, expiry, qty_on_hand_base,
              mrp_paise_per_pack
       FROM batches
       WHERE product_id IN (${placeholders}) AND qty_on_hand_base > 0
       ORDER BY expiry ASC, id ASC`
    )
    .bind(...ids)
    .all<LotInfo>();
  return result.results;
}

export async function getSettings(
  db: D1Database
): Promise<Record<string, string>> {
  const result = await db
    .prepare("SELECT key, value FROM settings WHERE key NOT LIKE '%_hash'")
    .all<{ key: string; value: string }>();
  return Object.fromEntries(result.results.map((row) => [row.key, row.value]));
}

export async function bootstrapDefaults(db: D1Database): Promise<void> {
  await db.batch([
    db.prepare(
      `INSERT OR IGNORE INTO tax_rates (id, name, rate_bps, is_default) VALUES
       (1, 'GST 0%', 0, 0), (2, 'GST 5%', 500, 0),
       (3, 'GST 12%', 1200, 1), (4, 'GST 18%', 1800, 0)`
    ),
    db.prepare(
      "INSERT OR IGNORE INTO counters (name, value) VALUES ('sale', 0), ('purchase', 0)"
    ),
    db.prepare(
      `INSERT OR IGNORE INTO settings (key, value) VALUES
       ('shop_name', 'MediStore Pharmacy'),
       ('shop_address', ''),
       ('shop_phone', ''),
       ('shop_gstin', ''),
       ('shop_drug_license', ''),
       ('receipt_footer', 'Thank you. Get well soon.'),
       ('max_roundoff_paise', '1000')`
    ),
  ]);
}
