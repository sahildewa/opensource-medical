import { Hono } from "hono";
import {
  authenticate,
  configuredIterations,
  createSession,
  csrfProtection,
  destroySession,
  guardFailure,
  guardStatus,
  guardSuccess,
  hashPassword,
  sessionCookie,
  clearSessionCookie,
  verifyPassword,
} from "../auth";
import type { AppEnv, Role } from "../env";
import {
  actor,
  asString,
  bad,
  bootstrapDefaults,
  getSettings,
  optionalString,
  readJson,
} from "./helpers";

export const publicRoutes = new Hono<AppEnv>();

// Session endpoints need the normal cookie/CSRF middleware; the rest of this
// router (health, setup, login) is intentionally public.
publicRoutes.use("/auth/me", authenticate);
publicRoutes.use("/auth/logout", authenticate, csrfProtection);

type UserRow = {
  id: number;
  email: string;
  name: string;
  role: Role;
  password_hash: string;
  is_active: number;
};

type PublicUser = { id: number; email: string; name: string; role: Role };

function publicUser(row: { id: number; email: string; name: string; role: Role }): PublicUser {
  return { id: row.id, email: row.email, name: row.name, role: row.role };
}

function isSecureRequest(url: string): boolean {
  return new URL(url).protocol === "https:";
}

function clientIp(header: string | undefined): string {
  return header?.trim() || "local";
}

publicRoutes.get("/health", (c) => c.json({ ok: true, app: c.env.APP_NAME }));

publicRoutes.get("/setup/status", async (c) => {
  const row = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM users").first<{
    count: number;
  }>();
  return c.json({
    needsSetup: (row?.count ?? 0) === 0,
    setupTokenConfigured: Boolean(c.env.SETUP_TOKEN),
  });
});

publicRoutes.post("/setup", async (c) => {
  const existing = await c.env.DB.prepare("SELECT COUNT(*) AS count FROM users").first<{
    count: number;
  }>();
  if ((existing?.count ?? 0) > 0) bad("This pharmacy is already set up", 409);

  const expectedToken = c.env.SETUP_TOKEN;
  if (!expectedToken) {
    bad("SETUP_TOKEN is not configured on the server", 503);
  }

  const body = await readJson<Record<string, unknown>>(c);
  const setupToken = asString(body.setupToken, "Setup token", { max: 300 });
  if (setupToken !== expectedToken) bad("Invalid setup token", 403);

  const name = asString(body.name, "Your name", { max: 120 });
  const email = asString(body.email, "Email", { max: 160 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad("Enter a valid email address");
  const password = asString(body.password, "Password", { max: 200 });
  if (password.length < 8) bad("Password must be at least 8 characters");
  const shopName = optionalString(body.shopName, "Shop name", 160);

  const hash = await hashPassword(password, configuredIterations(c.env));
  await bootstrapDefaults(c.env.DB);
  const created = await c.env.DB.prepare(
    "INSERT INTO users (email, name, role, password_hash) VALUES (?, ?, 'admin', ?) RETURNING *"
  )
    .bind(email, name, hash)
    .first<UserRow>();
  if (!created) bad("Could not create the admin user", 500);

  if (shopName) {
    await c.env.DB.prepare(
      "INSERT INTO settings (key, value) VALUES ('shop_name', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    )
      .bind(shopName)
      .run();
  }

  const session = await createSession(
    c.env,
    created.id,
    Number(c.env.SESSION_TTL_HOURS) || 12
  );
  c.header(
    "Set-Cookie",
    sessionCookie(
      session.token,
      Math.round((Number(c.env.SESSION_TTL_HOURS) || 12) * 3600),
      isSecureRequest(c.req.url)
    )
  );
  await c.env.DB.prepare(
    "INSERT INTO audit_log (user_id, action, entity, ip) VALUES (?, 'setup.completed', 'users', ?)"
  )
    .bind(created.id, clientIp(c.req.header("cf-connecting-ip")))
    .run();

  return c.json(
    {
      user: publicUser(created),
      csrfToken: session.csrfToken,
      shop: await getSettings(c.env.DB),
    },
    201
  );
});

publicRoutes.post("/auth/login", async (c) => {
  const body = await readJson<Record<string, unknown>>(c);
  const email = asString(body.email, "Email", { max: 160 }).toLowerCase();
  const password = asString(body.password, "Password", { max: 200 });
  const ip = clientIp(c.req.header("cf-connecting-ip"));

  const status = await guardStatus(c.env, ip);
  if (status.locked) {
    return c.json(
      {
        error: "Too many failed attempts. Try again later.",
        retryAfterSeconds: status.retryAfterSeconds,
      },
      429
    );
  }

  const user = await c.env.DB.prepare(
    "SELECT * FROM users WHERE email = ? AND is_active = 1"
  )
    .bind(email)
    .first<UserRow>();

  const ok = user ? await verifyPassword(password, user.password_hash) : false;

  if (!ok || !user) {
    await guardFailure(c.env, ip);
    await c.env.DB.prepare(
      "INSERT INTO login_events (email, ip, success, reason) VALUES (?, ?, 0, 'bad_credentials')"
    )
      .bind(email, ip)
      .run();
    return c.json({ error: "Invalid email or password" }, 401);
  }

  await guardSuccess(c.env, ip);
  const ttlHours = Number(c.env.SESSION_TTL_HOURS) || 12;
  const session = await createSession(c.env, user.id, ttlHours);
  c.header(
    "Set-Cookie",
    sessionCookie(session.token, Math.round(ttlHours * 3600), isSecureRequest(c.req.url))
  );
  await c.env.DB.prepare(
    "INSERT INTO login_events (email, ip, success, reason) VALUES (?, ?, 1, 'ok')"
  )
    .bind(email, ip)
    .run();
  await c.env.DB.prepare(
    "INSERT INTO audit_log (user_id, action, entity, ip) VALUES (?, 'auth.login', 'sessions', ?)"
  )
    .bind(user.id, ip)
    .run();

  return c.json({
    user: publicUser(user),
    csrfToken: session.csrfToken,
    shop: await getSettings(c.env.DB),
  });
});

publicRoutes.get("/auth/me", async (c) => {
  const user = actor(c);
  return c.json({
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
    csrfToken: user.csrfToken,
    shop: await getSettings(c.env.DB),
  });
});

publicRoutes.post("/auth/logout", async (c) => {
  const user = actor(c);
  await destroySession(c.env, user.sessionId);
  c.header("Set-Cookie", clearSessionCookie());
  await c.env.DB.prepare(
    "INSERT INTO audit_log (user_id, action, entity, ip) VALUES (?, 'auth.logout', 'sessions', ?)"
  )
    .bind(user.id, clientIp(c.req.header("cf-connecting-ip")))
    .run();
  return c.json({ ok: true });
});

