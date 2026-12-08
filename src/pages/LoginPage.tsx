import { useState, type FormEvent } from "react";
import { KeyRound, PackageCheck, Pill, ShieldCheck, Store } from "lucide-react";
import { api } from "../api";
import type { AuthResponse } from "../types";
import { Button, Field, Input } from "../components/ui";

export function LoginPage({
  mode,
  setupTokenConfigured,
  onAuthed,
}: {
  mode: "login" | "setup";
  setupTokenConfigured: boolean;
  onAuthed: (session: AuthResponse) => void;
}) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [shopName, setShopName] = useState("");
  const [setupToken, setSetupToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const session =
        mode === "setup"
          ? await api.post<AuthResponse>("/setup", {
              setupToken,
              name,
              email,
              password,
              shopName,
            })
          : await api.post<AuthResponse>("/auth/login", { email, password });
      onAuthed(session);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not sign in");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-accent p-10 text-white lg:flex">
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/10" />
        <div className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-black/10" />
        <div className="relative flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
            <Pill className="h-5 w-5" />
          </div>
          <div>
            <p className="text-base font-semibold">MediStore</p>
            <p className="text-xs text-white/70">Pharmacy counter</p>
          </div>
        </div>
        <div className="relative max-w-md">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">
            Batch-safe stock.
            <br />
            First-expiry billing.
          </h1>
          <p className="mt-4 text-sm leading-6 text-white/80">
            A calm counter app for a single pharmacy. Every unit is tracked by
            batch and expiry, and every bill reduces the right stock atomically.
          </p>
          <ul className="mt-8 space-y-4 text-sm">
            <li className="flex items-start gap-3">
              <PackageCheck className="mt-0.5 h-4 w-4 shrink-0 text-white/80" />
              <span>
                <strong className="font-medium">One ledger.</strong> Purchases,
                sales, returns and cancellations all write stock movements.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-white/80" />
              <span>
                <strong className="font-medium">No expired sales.</strong> The
                server blocks expired batches even if the screen is stale.
              </span>
            </li>
            <li className="flex items-start gap-3">
              <Store className="mt-0.5 h-4 w-4 shrink-0 text-white/80" />
              <span>
                <strong className="font-medium">Runs locally.</strong> Your data
                stays on this PC until you choose to deploy.
              </span>
            </li>
          </ul>
        </div>
      </div>

      <div className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white">
              <Pill className="h-5 w-5" />
            </div>
            <span className="text-base font-semibold">MediStore</span>
          </div>

          <p className="text-xs font-semibold uppercase tracking-wide text-accent">
            {mode === "setup" ? "First run" : "Welcome back"}
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight">
            {mode === "setup" ? "Set up your pharmacy" : "Sign in"}
          </h2>
          <p className="mt-1 text-sm text-muted">
            {mode === "setup"
              ? "Create the first admin account. This screen only works once."
              : "Use your pharmacy staff account."}
          </p>

          {error ? (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger"
            >
              {error}
            </div>
          ) : null}

          <form onSubmit={submit} className="mt-6 space-y-4">
            {mode === "setup" ? (
              <>
                <Field label="Setup token" required hint="from your server setup">
                  <Input
                    type="password"
                    autoComplete="off"
                    value={setupToken}
                    onChange={(event) => setSetupToken(event.target.value)}
                    placeholder={setupTokenConfigured ? "SETUP_TOKEN value" : "SETUP_TOKEN not configured"}
                    required
                  />
                </Field>
                <Field label="Shop name">
                  <Input
                    value={shopName}
                    onChange={(event) => setShopName(event.target.value)}
                    placeholder="e.g. Sunrise Pharmacy"
                    autoComplete="organization"
                  />
                </Field>
                <Field label="Your name" required>
                  <Input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Owner name"
                    autoComplete="name"
                    required
                  />
                </Field>
              </>
            ) : null}

            <Field label="Email" required>
              <Input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@pharmacy.local"
                autoComplete="username"
                required
              />
            </Field>
            <Field label="Password" required hint="at least 8 characters">
              <Input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••"
                autoComplete={mode === "setup" ? "new-password" : "current-password"}
                required
                minLength={8}
              />
            </Field>

            <Button type="submit" size="lg" loading={busy} className="w-full">
              <KeyRound className="h-4 w-4" />
              {mode === "setup" ? "Create pharmacy" : "Sign in"}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
