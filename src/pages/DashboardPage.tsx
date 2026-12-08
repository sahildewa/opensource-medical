import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Clock3,
  Eye,
  EyeOff,
  RefreshCw,
} from "lucide-react";
import { useFetch } from "../hooks";
import { canSeeSales } from "../../shared/dashboard";
import { formatPaise } from "../../shared/money";
import { formatQty } from "../../shared/units";
import { previewed, showsSeeAll } from "../../shared/preview";
import {
  formatDateTime,
  formatDate,
  formatTime,
  latestTime,
} from "../lib/format";
import type { AlertsData, DashboardData, LowStockRow, User } from "../types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  PageHeader,
  Spinner,
  Stat,
  Td,
  Th,
  TableWrap,
} from "../components/ui";
import { expiryMeta } from "../lib/stock";

type AttentionRow = LowStockRow & { state: "out" | "below" | "not_set" };

const SALES_HIDDEN_KEY = "medistore.hideSales";
const MASKED_AMOUNT = "₹ ••••";

/** Amounts start masked on the first visit; later visits keep the choice. */
function readSalesHidden(): boolean {
  try {
    return localStorage.getItem(SALES_HIDDEN_KEY) !== "shown";
  } catch {
    return true;
  }
}

function rememberSalesHidden(hidden: boolean): void {
  try {
    localStorage.setItem(SALES_HIDDEN_KEY, hidden ? "hidden" : "shown");
  } catch {
    // Private modes can block storage; the toggle still works for this visit.
  }
}

export function DashboardPage({
  user,
  navigate,
}: {
  user: User;
  navigate: (route: string) => void;
}) {
  const dash = useFetch<DashboardData>("/dashboard");
  const alerts = useFetch<AlertsData>("/alerts");
  const [refreshing, setRefreshing] = useState(false);
  const [expandedExpiry, setExpandedExpiry] = useState(false);
  const [expandedLow, setExpandedLow] = useState(false);
  const [salesHidden, setSalesHidden] = useState(readSalesHidden);
  const showSales = canSeeSales(user.role);
  const updatedAt = latestTime([dash.updatedAt, alerts.updatedAt]);

  const expiryAll = alerts.data?.nearExpiry ?? [];
  const expiryRows = previewed(expiryAll, expandedExpiry);

  // Out of stock first, then below level, then the medicines with no level,
  // so the card and the stat tile always describe the same items.
  const attention = useMemo<AttentionRow[]>(
    () => [
      ...(alerts.data?.outOfStock ?? []).map((row) => ({
        ...row,
        state: "out" as const,
      })),
      ...(alerts.data?.lowStock ?? []).map((row) => ({
        ...row,
        state: "below" as const,
      })),
      ...(alerts.data?.reorderNotSet ?? []).map((row) => ({
        ...row,
        state: "not_set" as const,
      })),
    ],
    [alerts.data]
  );
  const attentionRows = previewed(attention, expandedLow);

  function toggleSales() {
    const next = !salesHidden;
    setSalesHidden(next);
    rememberSalesHidden(next);
  }

  const salesValue = (paise: number) =>
    salesHidden ? MASKED_AMOUNT : formatPaise(paise);
  const salesHint = (text: string) => (salesHidden ? "hidden" : text);
  const salesToggle = (
    <button
      type="button"
      onClick={toggleSales}
      aria-label={salesHidden ? "Show sales amounts" : "Hide sales amounts"}
      aria-pressed={salesHidden}
      className="rounded-md p-1 text-muted hover:bg-paper hover:text-ink"
    >
      {salesHidden ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
    </button>
  );

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    await Promise.all([dash.reload(), alerts.reload()]);
    setRefreshing(false);
  }

  return (
    <div>
      <PageHeader
        title={`Good ${greeting()}, ${user.name.split(" ")[0]}`}
        subtitle={`${dash.data?.date ? formatDate(dash.data.date) : "Today"} · counter overview`}
        actions={
          <>
            {updatedAt ? (
              <span className="text-[11px] text-muted">
                Updated {formatTime(updatedAt)}
              </span>
            ) : null}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              <RefreshCw className={refreshing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              {refreshing ? "Refreshing…" : "Refresh"}
            </Button>
            <Button size="sm" onClick={() => navigate("billing")}>
              New bill <ArrowRight className="h-4 w-4" />
            </Button>
          </>
        }
      />

      <ErrorBanner message={dash.error ?? alerts.error} />

      {dash.loading && !dash.data ? (
        <Spinner label="Loading today" />
      ) : (
        <>
          <div
            className={`grid grid-cols-2 gap-3 ${
              showSales ? "lg:grid-cols-3" : "lg:grid-cols-2"
            }`}
          >
            {showSales ? (
              <>
                <Stat
                  label="Sales today"
                  value={salesValue(dash.data?.totalPaise ?? 0)}
                  hint={salesHint(`${dash.data?.bills ?? 0} bill(s)`)}
                  action={salesToggle}
                />
                <Stat
                  label="Sales · last 7 days"
                  value={salesValue(dash.data?.salesWeek?.totalPaise ?? 0)}
                  hint={salesHint(
                    `${dash.data?.salesWeek?.bills ?? 0} bill(s) · today included`
                  )}
                  action={salesToggle}
                />
                <Stat
                  label="Sales · this month"
                  value={salesValue(dash.data?.salesMonth?.totalPaise ?? 0)}
                  hint={salesHint(
                    `${dash.data?.salesMonth?.bills ?? 0} bill(s) · month to date`
                  )}
                  action={salesToggle}
                />
                <Stat
                  label="GST collected"
                  value={formatPaise(dash.data?.taxPaise ?? 0)}
                  hint="included in MRP"
                />
              </>
            ) : null}
            <Stat
              label="Low stock"
              value={String(dash.data?.stockAttentionCount ?? 0)}
              hint={
                (dash.data?.stockAttentionCount ?? 0) === 0
                  ? "at or below reorder level"
                  : `${dash.data?.outOfStockCount ?? 0} out of stock · ${
                      dash.data?.lowStockCount ?? 0
                    } below level · ${
                      dash.data?.reorderNotSetCount ?? 0
                    } without a level`
              }
              tone={
                (dash.data?.stockAttentionCount ?? 0) > 0 ? "warn" : "neutral"
              }
            />
            <Stat
              label="Credit due"
              value={formatPaise(dash.data?.creditDuePaise ?? 0)}
              hint="unpaid customer balances"
              tone={(dash.data?.creditDuePaise ?? 0) > 0 ? "danger" : "neutral"}
            />
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat
              label="Expiring ≤ 90 days"
              value={String(dash.data?.nearExpiryCount ?? 0)}
              tone={(dash.data?.nearExpiryCount ?? 0) > 0 ? "warn" : "neutral"}
            />
            <Stat
              label="Expired batches"
              value={String(dash.data?.expiredCount ?? 0)}
              tone={(dash.data?.expiredCount ?? 0) > 0 ? "danger" : "neutral"}
            />
            <Stat
              label="Online orders"
              value={String(dash.data?.onlineBills ?? 0)}
              hint="today"
            />
            <Stat
              label="Home deliveries"
              value={String(dash.data?.homeDeliveryBills ?? 0)}
              hint="today"
            />
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            <Card>
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <div className="flex items-center gap-2">
                  <Clock3 className="h-4 w-4 text-warn" />
                  <h2 className="text-sm font-semibold">Expiry watchlist</h2>
                </div>
                <Badge tone="warn">{expiryAll.length}</Badge>
              </div>
              {alerts.loading && !alerts.data ? (
                <Spinner />
              ) : expiryAll.length === 0 ? (
                <EmptyState title="Nothing expiring in the next 90 days" />
              ) : (
                <>
                  <ul
                    className={
                      expandedExpiry
                        ? "max-h-80 divide-y divide-line overflow-y-auto"
                        : "divide-y divide-line"
                    }
                  >
                    {expiryRows.map((batch) => {
                      const meta = expiryMeta(batch.expiry);
                      return (
                        <li
                          key={batch.batch_id}
                          className="flex items-center justify-between gap-3 px-4 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium">{batch.name}</p>
                            <p className="text-[11px] text-muted">
                              Batch {batch.batch_no} · {batch.qty_on_hand_base}{" "}
                              {batch.unit_label}(s) · {formatDate(batch.expiry)}
                            </p>
                          </div>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </li>
                      );
                    })}
                  </ul>
                  {showsSeeAll(expiryAll.length) ? (
                    <div className="border-t border-line px-4 py-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setExpandedExpiry((open) => !open)}
                      >
                        {expandedExpiry
                          ? "Show less"
                          : `See all (${expiryAll.length})`}
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </Card>

            <Card>
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <div className="flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-danger" />
                  <h2 className="text-sm font-semibold">Low stock</h2>
                </div>
                <Badge tone="danger">{attention.length}</Badge>
              </div>
              {alerts.loading && !alerts.data ? (
                <Spinner />
              ) : attention.length === 0 ? (
                <EmptyState title="All reorder levels are healthy" />
              ) : (
                <>
                  <ul
                    className={
                      expandedLow
                        ? "max-h-80 divide-y divide-line overflow-y-auto"
                        : "divide-y divide-line"
                    }
                  >
                    {attentionRows.map((row) => (
                      <li
                        key={`${row.state}-${row.id}`}
                        className="flex items-center justify-between gap-3 px-4 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{row.name}</p>
                          <p className="text-[11px] text-muted">
                            {attentionDetail(row)}
                          </p>
                        </div>
                        <Badge tone={attentionBadge(row).tone}>
                          {attentionBadge(row).label}
                        </Badge>
                      </li>
                    ))}
                  </ul>
                  {showsSeeAll(attention.length) ? (
                    <div className="border-t border-line px-4 py-2">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setExpandedLow((open) => !open)}
                      >
                        {expandedLow
                          ? "Show less"
                          : `See all (${attention.length})`}
                      </Button>
                    </div>
                  ) : null}
                </>
              )}
            </Card>
          </div>

          <div className="mt-6">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Recent bills</h2>
              <Button variant="ghost" size="sm" onClick={() => navigate("sales")}>
                All sales <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
            {(dash.data?.recentSales.length ?? 0) === 0 ? (
              <Card>
                <EmptyState
                  title="No bills yet"
                  description="Open Billing to create the first bill."
                  action={<Button onClick={() => navigate("billing")}>New bill</Button>}
                />
              </Card>
            ) : (
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Bill</Th>
                    <Th>When</Th>
                    <Th>Patient</Th>
                    <Th className="text-right">Total</Th>
                    <Th>Payment</Th>
                  </tr>
                </thead>
                <tbody>
                  {dash.data?.recentSales.map((sale) => (
                    <tr key={sale.id} className="hover:bg-paper/60">
                      <Td className="font-medium">{sale.bill_no}</Td>
                      <Td className="text-muted">{formatDateTime(sale.created_at)}</Td>
                      <Td>{sale.patient_name ?? "Walk-in"}</Td>
                      <Td className="num text-right">
                        {formatPaise(sale.total_paise)}
                      </Td>
                      <Td>
                        <Badge
                          tone={
                            sale.payment_status === "paid"
                              ? "ok"
                              : sale.payment_status === "partial"
                                ? "warn"
                                : "danger"
                          }
                        >
                          {sale.payment_status}
                        </Badge>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function attentionDetail(row: AttentionRow): string {
  const qty = `${row.sellable_base} ${row.unit_label}(s) left`;
  const level =
    row.reorder_level_base > 0
      ? `reorder at ${formatQty(row.reorder_level_base, row.pack_size, row.unit_label)}`
      : "no reorder level";
  return `${qty} · ${level}`;
}

function attentionBadge(row: AttentionRow): {
  tone: "danger" | "warn" | "neutral";
  label: string;
} {
  if (row.state === "out") return { tone: "danger", label: "out of stock" };
  if (row.state === "below") return { tone: "warn", label: "low" };
  return { tone: "neutral", label: "no level" };
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "morning";
  if (hour < 17) return "afternoon";
  return "evening";
}
