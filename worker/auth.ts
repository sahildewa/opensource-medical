import type { Context, Next } from "hono";
import { HTTPException } from "hono/http-exception";
import type { AppEnv, Env, Permission, Role, SessionUser } from "./env";

const encoder = new TextEncoder();
export const SESSION_COOKIE = "pharm_sid";
export const DEFAULT_ITERATIONS = 25_000;

/* ------------------------------------------------------------------ base64 */

export function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function b64urlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(value.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function randomToken(byteLength = 32): string {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return b64url(bytes);
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

/* --------------------------------------------------------------- passwords */

async function derivePassword(
  password: string,
  salt: Uint8Array,
  iterations: number
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256
  );
  return new Uint8Array(bits);
}

export async function hashPassword(
  password: string,
  iterations = DEFAULT_ITERATIONS
): Promise<string> {
  if (password.length < 8) throw new Error("Password must be at least 8 characters");
  return hashSecret(password, iterations);
}

/** A manager passcode is 4 to 8 digits; it is hashed with the same salt and
 * PBKDF2 scheme as a password, never stored in plain text. */
export async function hashPin(
  pin: string,
  iterations = DEFAULT_ITERATIONS
): Promise<string> {
  if (!/^\d{4,8}$/.test(pin)) throw new Error("Passcode must be 4 to 8 digits");
  return hashSecret(pin, iterations);
}

async function hashSecret(value: string, iterations: number): Promise<string> {
  if (!Number.isInteger(iterations) || iterations < 1_000) {
    throw new Error("PBKDF2 iterations must be at least 1000");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const derived = await derivePassword(value, salt, iterations);
  return `pbkdf2$sha256$${iterations}$${b64url(salt)}$${b64url(derived)}`;
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 5 || parts[0] !== "pbkdf2" || parts[1] !== "sha256") return false;
  const iterations = Number(parts[2]);
  if (!Number.isInteger(iterations) || iterations < 1_000) return false;
  try {
    const salt = b64urlToBytes(parts[3]);
    const expected = b64urlToBytes(parts[4]);
    const actual = await derivePassword(password, salt, iterations);
    return timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function configuredIterations(env: Env): number {
  const parsed = Number(env.PBKDF2_ITERATIONS);
  return Number.isInteger(parsed) && parsed >= 1_000 ? parsed : DEFAULT_ITERATIONS;
}

/* ---------------------------------------------------------------- sessions */

export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return null;
}

export function sessionCookie(token: string, maxAgeSeconds: number, secure: boolean): string {
  const flags = [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) flags.push("Secure");
  return flags.join("; ");
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}

export async function createSession(
  env: Env,
  userId: number,
  ttlHours: number
): Promise<{ token: string; csrfToken: string; expiresAt: string }> {
  const token = randomToken(32);
  const id = await sha256Hex(token);
  const csrfToken = randomToken(24);
  const expiresAt = new Date(Date.now() + ttlHours * 3_600_000).toISOString();
  await env.DB.prepare(
    "INSERT INTO sessions (id, user_id, csrf_token, expires_at) VALUES (?, ?, ?, ?)"
  )
    .bind(id, userId, csrfToken, expiresAt)
    .run();
  await env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?")
    .bind(new Date().toISOString())
    .run();
  return { token, csrfToken, expiresAt };
}

export async function destroySession(env: Env, sessionId: string): Promise<void> {
  await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(sessionId).run();
}

/* ----------------------------------------------------------- permissions */

const PERMISSIONS: Record<Role, Permission[]> = {
  admin: [
    "dashboard",
    "sales",
    "sales_return",
    "purchases",
    "stock",
    "masters",
    "reports",
    "users",
    "settings",
  ],
  pharmacist: [
    "dashboard",
    "sales",
    "sales_return",
    "purchases",
    "stock",
    "masters",
    "reports",
  ],
  cashier: ["dashboard", "sales"],
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role]?.includes(permission) ?? false;
}

export function guard(permission: Permission) {
  return async (c: Context<AppEnv>, next: Next) => {
    const user = c.get("user");
    if (!user || !can(user.role, permission)) {
      return c.json({ error: "You do not have permission for this action" }, 403);
    }
    await next();
  };
}

/* --------------------------------------------------------------- middleware */

type JoinedSession = {
  session_id: string;
  csrf_token: string;
  id: number;
  email: string;
  name: string;
  role: Role;
  is_active: number;
};

export async function authenticate(c: Context<AppEnv>, next: Next) {
  const token = readCookie(c.req.header("cookie") ?? null, SESSION_COOKIE);
  if (!token) return c.json({ error: "Not signed in" }, 401);
  const id = await sha256Hex(token);
  const row = await c.env.DB.prepare(
    `SELECT s.id AS session_id, s.csrf_token, u.id, u.email, u.name, u.role, u.is_active
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND s.expires_at > ?`
  )
    .bind(id, new Date().toISOString())
    .first<JoinedSession>();

  if (!row || row.is_active !== 1) {
    return c.json({ error: "Session expired, please sign in again" }, 401);
  }
  const user: SessionUser = {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    sessionId: row.session_id,
    csrfToken: row.csrf_token,
  };
  c.set("user", user);
  await next();
}

export async function csrfProtection(c: Context<AppEnv>, next: Next) {
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
  const user = c.get("user");
  const header = c.req.header("x-csrf-token") ?? "";
  if (!user || !header || header !== user.csrfToken) {
    return c.json({ error: "Invalid CSRF token. Refresh and try again." }, 403);
  }
  await next();
}

/* ------------------------------------------------------------------- audit */

export async function audit(
  c: Context<AppEnv>,
  action: string,
  entity?: string,
  entityId?: string | number,
  detail?: string
): Promise<void> {
  const user = c.get("user") as SessionUser | undefined;
  try {
    await c.env.DB.prepare(
      `INSERT INTO audit_log (user_id, action, entity, entity_id, detail, ip)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(
        user?.id ?? null,
        action,
        entity ?? null,
        entityId === undefined ? null : String(entityId),
        detail ?? null,
        c.req.header("cf-connecting-ip") ?? "local"
      )
      .run();
  } catch (error) {
    console.error("audit log failed", error);
  }
}

export function bodyLimit<T>(value: T, message: string): T {
  if (value === undefined || value === null) throw new HTTPException(400, { message });
  return value;
}

/* ----------------------------------------------------- durable object guard */

type GuardState = { failures: number[]; lockedUntil: number };

const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;
const MAX_FAILURES = 8;

export class AuthGuardDO {
  constructor(private readonly state: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    const now = Date.now();
    const state: GuardState =
      (await this.state.storage.get<GuardState>("state")) ?? {
        failures: [],
        lockedUntil: 0,
      };

    state.failures = state.failures.filter((at) => now - at < WINDOW_MS);
    if (state.lockedUntil && state.lockedUntil <= now) state.lockedUntil = 0;

    if (path === "/status") {
      const retryAfterSeconds = state.lockedUntil
        ? Math.ceil((state.lockedUntil - now) / 1000)
        : 0;
      return Response.json({
        locked: retryAfterSeconds > 0,
        retryAfterSeconds,
        failures: state.failures.length,
      });
    }

    if (path === "/fail") {
      const requested = Number(new URL(request.url).searchParams.get("limit"));
      const limit =
        Number.isInteger(requested) && requested >= 1
          ? Math.min(requested, 20)
          : MAX_FAILURES;
      state.failures.push(now);
      if (state.failures.length >= limit) {
        state.lockedUntil = now + LOCK_MS;
        state.failures = [];
      }
      await this.state.storage.put("state", state);
      return Response.json({
        locked: state.lockedUntil > now,
        retryAfterSeconds: state.lockedUntil
          ? Math.ceil((state.lockedUntil - now) / 1000)
          : 0,
      });
    }

    if (path === "/success") {
      await this.state.storage.delete("state");
      return Response.json({ ok: true });
    }

    return new Response("Not found", { status: 404 });
  }
}

export async function guardStatus(
  env: Env,
  ip: string
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const stub = env.AUTH_GUARD.get(env.AUTH_GUARD.idFromName(`ip:${ip}`));
  const response = await stub.fetch("https://auth-guard/status");
  return (await response.json()) as { locked: boolean; retryAfterSeconds: number };
}

export async function guardFailure(env: Env, ip: string): Promise<void> {
  const stub = env.AUTH_GUARD.get(env.AUTH_GUARD.idFromName(`ip:${ip}`));
  await stub.fetch("https://auth-guard/fail", { method: "POST" });
}

export async function guardSuccess(env: Env, ip: string): Promise<void> {
  const stub = env.AUTH_GUARD.get(env.AUTH_GUARD.idFromName(`ip:${ip}`));
  await stub.fetch("https://auth-guard/success", { method: "POST" });
}

/* ------------------------------------------- sensitive-action confirmation */

/** Five wrong passwords/passcodes lock that user out for fifteen minutes. */
export const CONFIRM_MAX_FAILURES = 5;
export const CONFIRM_LOCK_MINUTES = 15;

function confirmationStub(env: Env, userId: number) {
  return env.AUTH_GUARD.get(env.AUTH_GUARD.idFromName(`confirm:${userId}`));
}

export async function confirmationStatus(
  env: Env,
  userId: number
): Promise<{ locked: boolean; retryAfterSeconds: number }> {
  const response = await confirmationStub(env, userId).fetch("https://auth-guard/status");
  return (await response.json()) as { locked: boolean; retryAfterSeconds: number };
}

export async function confirmationFailure(env: Env, userId: number): Promise<void> {
  await confirmationStub(env, userId).fetch(
    `https://auth-guard/fail?limit=${CONFIRM_MAX_FAILURES}`,
    { method: "POST" }
  );
}

export async function confirmationSuccess(env: Env, userId: number): Promise<void> {
  await confirmationStub(env, userId).fetch("https://auth-guard/success", {
    method: "POST",
  });
}
