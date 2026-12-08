import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { authenticate, csrfProtection } from "./auth";
import type { AppEnv } from "./env";
import { archiveRoutes } from "./api/archive";
import { masterRoutes } from "./api/master";
import { publicRoutes } from "./api/public";
import { purchaseRoutes } from "./api/purchases";
import { returnRoutes } from "./api/returns";
import { salesRoutes } from "./api/sales";
import { stockRoutes } from "./api/stock";

const app = new Hono<AppEnv>();

app.onError((error, c) => {
  if (error instanceof HTTPException) {
    return c.json({ error: error.message }, error.status);
  }
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("UNIQUE constraint failed")) {
    return c.json({ error: "A record with these details already exists" }, 409);
  }
  if (message.includes("EXPIRED_BATCH")) {
    return c.json({ error: "Expired stock cannot be sold" }, 409);
  }
  if (message.includes("CHECK constraint failed")) {
    return c.json(
      { error: "Stock constraint failed: the quantity would become invalid (for example negative stock)" },
      409
    );
  }
  console.error("Unhandled API error", error);
  return c.json({ error: "Unexpected server error" }, 500);
});

app.use("/api/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "same-origin");
  c.header("X-Frame-Options", "DENY");
  await next();
});

// Public routes are registered before the authentication middleware so the
// login screen and first-run setup work without a session.
app.route("/api", publicRoutes);

app.use("/api/*", authenticate);
app.use("/api/*", csrfProtection);

const protectedRoutes = new Hono<AppEnv>();
protectedRoutes.route("/", masterRoutes);
protectedRoutes.route("/", stockRoutes);
protectedRoutes.route("/", purchaseRoutes);
protectedRoutes.route("/", returnRoutes);
protectedRoutes.route("/", salesRoutes);
protectedRoutes.route("/", archiveRoutes);
app.route("/api", protectedRoutes);

app.notFound((c) => {
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "Endpoint not found" }, 404);
  }
  return c.env.ASSETS.fetch(c.req.raw);
});

export default app;
