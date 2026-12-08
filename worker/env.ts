export type Role = "admin" | "pharmacist" | "cashier";

export interface Env {
  DB: D1Database;
  AUTH_GUARD: DurableObjectNamespace;
  ASSETS: Fetcher;
  APP_NAME: string;
  PBKDF2_ITERATIONS: string;
  SESSION_TTL_HOURS: string;
  SETUP_TOKEN?: string;
}

export type SessionUser = {
  id: number;
  email: string;
  name: string;
  role: Role;
  sessionId: string;
  csrfToken: string;
};

export type AppEnv = {
  Bindings: Env;
  Variables: {
    user: SessionUser;
  };
};

export type Permission =
  | "dashboard"
  | "sales"
  | "sales_return"
  | "purchases"
  | "stock"
  | "masters"
  | "reports"
  | "users"
  | "settings";
