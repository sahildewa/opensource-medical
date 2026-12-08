import { useEffect, useState } from "react";
import { Loader2, Pill } from "lucide-react";
import { ApiError, api, setCsrfToken } from "./api";
import { canAccess } from "./authz";
import { useHashRoute } from "./hooks";
import { Layout } from "./components/Layout";
import { Button, Card } from "./components/ui";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { BillingPage } from "./pages/BillingPage";
import { SalesPage } from "./pages/SalesPage";
import { StockPage } from "./pages/StockPage";
import { PurchasesPage } from "./pages/PurchasesPage";
import { MastersPage } from "./pages/MastersPage";
import { SettingsPage } from "./pages/SettingsPage";
import type { AuthResponse, ShopSettings } from "./types";

type BootState =
  | { phase: "loading" }
  | { phase: "login"; needsSetup: boolean; setupTokenConfigured: boolean }
  | { phase: "ready"; session: AuthResponse }
  | { phase: "error"; message: string };

export default function App() {
  const [boot, setBoot] = useState<BootState>({ phase: "loading" });
  const { route, navigate } = useHashRoute();

  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        const status = await api.get<{
          needsSetup: boolean;
          setupTokenConfigured: boolean;
        }>("/setup/status");
        if (cancelled) return;
        if (status.needsSetup) {
          setBoot({
            phase: "login",
            needsSetup: true,
            setupTokenConfigured: status.setupTokenConfigured,
          });
          return;
        }
        try {
          const session = await api.get<AuthResponse>("/auth/me");
          if (cancelled) return;
          setCsrfToken(session.csrfToken);
          setBoot({ phase: "ready", session });
        } catch (caught) {
          if (cancelled) return;
          if (caught instanceof ApiError && caught.status === 401) {
            setBoot({
              phase: "login",
              needsSetup: false,
              setupTokenConfigured: status.setupTokenConfigured,
            });
          } else {
            setBoot({
              phase: "error",
              message: caught instanceof Error ? caught.message : "Could not reach the server",
            });
          }
        }
      } catch (caught) {
        if (!cancelled) {
          setBoot({
            phase: "error",
            message: caught instanceof Error ? caught.message : "Could not reach the server",
          });
        }
      }
    }
    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () =>
      setBoot({ phase: "login", needsSetup: false, setupTokenConfigured: true });
    window.addEventListener("medistore:unauthorized", onUnauthorized);
    return () => window.removeEventListener("medistore:unauthorized", onUnauthorized);
  }, []);

  if (boot.phase === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> Opening MediStore…
        </div>
      </div>
    );
  }

  if (boot.phase === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <Card className="max-w-md p-6 text-center">
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-danger-soft text-danger">
            <Pill className="h-5 w-5" />
          </div>
          <h1 className="text-base font-semibold">Cannot start the app</h1>
          <p className="mt-1 text-sm text-muted">{boot.message}</p>
          <p className="mt-3 text-xs text-muted">
            Check the internet connection, then retry. If it keeps failing, contact whoever
            manages the pharmacy server.
          </p>
          <Button className="mt-4" onClick={() => window.location.reload()}>
            Retry
          </Button>
        </Card>
      </div>
    );
  }

  if (boot.phase === "login") {
    return (
      <LoginPage
        mode={boot.needsSetup ? "setup" : "login"}
        setupTokenConfigured={boot.setupTokenConfigured}
        onAuthed={(session) => {
          setCsrfToken(session.csrfToken);
          setBoot({ phase: "ready", session });
          navigate("dashboard");
        }}
      />
    );
  }

  const { session } = boot;
  const allowed = canAccess(session.user.role, route);

  async function logout() {
    try {
      await api.post("/auth/logout");
    } catch {
      // The local session may already be gone; clearing the client is enough.
    }
    setCsrfToken("");
    setBoot({ phase: "login", needsSetup: false, setupTokenConfigured: true });
  }

  function updateShop(shop: ShopSettings) {
    setBoot({ phase: "ready", session: { ...session, shop } });
  }

  function page() {
    if (!allowed) {
      return (
        <Card className="p-8 text-center">
          <h1 className="text-base font-semibold">No access to this screen</h1>
          <p className="mt-1 text-sm text-muted">
            Your role ({session.user.role}) does not include this area. Ask an admin if you
            need it.
          </p>
          <Button className="mt-4" onClick={() => navigate("dashboard")}>
            Back to dashboard
          </Button>
        </Card>
      );
    }
    switch (route) {
      case "billing":
        return <BillingPage catalogueShop={session.shop} navigate={navigate} />;
      case "sales":
        return (
          <SalesPage
            role={session.user.role}
            shop={session.shop}
            navigate={navigate}
          />
        );
      case "stock":
        return <StockPage navigate={navigate} shop={session.shop} />;
      case "purchases":
        return <PurchasesPage navigate={navigate} />;
      case "masters":
        return <MastersPage />;
      case "settings":
        return <SettingsPage onShopUpdate={updateShop} />;
      case "dashboard":
      default:
        return <DashboardPage user={session.user} navigate={navigate} />;
    }
  }

  return (
    <Layout
      user={session.user}
      route={route}
      navigate={navigate}
      onLogout={() => void logout()}
      shopName={session.shop.shop_name || "MediStore"}
    >
      {page()}
    </Layout>
  );
}
