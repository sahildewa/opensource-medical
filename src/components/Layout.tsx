import { useState, type ComponentType, type ReactNode } from "react";
import {
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Pill,
  ReceiptText,
  Settings,
  ShoppingBag,
  Truck,
  X,
} from "lucide-react";
import { NAV_ITEMS, type NavKey } from "../authz";
import type { User } from "../types";
import { cn } from "../lib/cn";

const ICONS: Record<NavKey, ComponentType<{ className?: string }>> = {
  dashboard: LayoutDashboard,
  billing: ShoppingBag,
  sales: ReceiptText,
  stock: Package,
  purchases: Truck,
  masters: Pill,
  settings: Settings,
};

export function Layout({
  user,
  route,
  navigate,
  onLogout,
  shopName,
  children,
}: {
  user: User;
  route: string;
  navigate: (route: string) => void;
  onLogout: () => void;
  shopName: string;
  children: ReactNode;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const allowed = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const primary = allowed.slice(0, 3);
  const moreItems = allowed.filter((item) => !primary.includes(item));

  const go = (key: string) => {
    setMoreOpen(false);
    navigate(key);
  };

  return (
    <div className="min-h-screen bg-paper">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-line bg-surface lg:flex">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-accent text-white">
            <Pill className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{shopName}</p>
            <p className="text-[11px] text-muted">Pharmacy counter</p>
          </div>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {allowed.map((item) => {
            const Icon = ICONS[item.key];
            const active = route === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => go(item.key)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-accent-soft text-accent"
                    : "text-muted hover:bg-paper hover:text-ink"
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </nav>
        <div className="border-t border-line p-3">
          <div className="mb-2 flex items-center gap-2 rounded-xl px-2 py-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold uppercase text-accent">
              {user.name.slice(0, 2)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium">{user.name}</p>
              <p className="text-[11px] capitalize text-muted">{user.role}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-medium text-muted hover:bg-paper hover:text-ink"
          >
            <LogOut className="h-4 w-4" /> Sign out
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white">
            <Pill className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{shopName}</p>
            <p className="text-[10px] capitalize text-muted">
              {user.name} · {user.role}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="rounded-lg p-2 text-muted hover:bg-paper"
          aria-label="Sign out"
        >
          <LogOut className="h-4 w-4" />
        </button>
      </header>

      <main className="mx-auto w-full max-w-[1440px] px-4 pb-24 pt-5 sm:px-6 lg:pb-10 lg:pl-[264px] lg:pr-8">
        {children}
      </main>

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface lg:hidden">
        <div className="mx-auto flex max-w-lg items-stretch justify-around px-2 pt-1">
          {primary.map((item) => {
            const Icon = ICONS[item.key];
            const active = route === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => go(item.key)}
                className={cn(
                  "flex min-w-[64px] flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[10px] font-medium",
                  active ? "text-accent" : "text-muted"
                )}
              >
                <Icon className="h-5 w-5" />
                {item.short}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            className={cn(
              "flex min-w-[64px] flex-col items-center gap-0.5 rounded-lg px-2 py-1.5 text-[10px] font-medium",
              moreItems.some((item) => item.key === route) ? "text-accent" : "text-muted"
            )}
          >
            <Menu className="h-5 w-5" />
            More
          </button>
        </div>
      </nav>

      {moreOpen ? (
        <div className="fixed inset-0 z-40 bg-ink/40 lg:hidden" role="dialog" aria-modal>
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0"
            onClick={() => setMoreOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 rounded-t-2xl border border-line bg-surface p-4 pb-8 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-sm font-semibold">More</p>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="rounded-lg p-1.5 text-muted hover:bg-paper"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {moreItems.map((item) => {
                const Icon = ICONS[item.key];
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => go(item.key)}
                    className="flex items-center gap-2 rounded-xl border border-line px-3 py-3 text-sm font-medium hover:bg-paper"
                  >
                    <Icon className="h-4 w-4 text-accent" />
                    {item.label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={onLogout}
                className="flex items-center gap-2 rounded-xl border border-line px-3 py-3 text-sm font-medium text-muted hover:bg-paper"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
