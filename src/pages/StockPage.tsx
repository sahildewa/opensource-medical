import { useMemo, useState } from "react";
import { PackagePlus, Printer, RefreshCw, Search, Trash2, Undo2 } from "lucide-react";
import { api } from "../api";
import { useCatalogue, useFetch } from "../hooks";
import { formatPaise } from "../../shared/money";
import { formatQty } from "../../shared/units";
import type {
  LowStockRow,
  ShopSettings,
  StockBatch,
  SupplierReturn,
} from "../types";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Field,
  Input,
  Modal,
  PageHeader,
  Spinner,
  Stat,
} from "../components/ui";
import { StockActionModal } from "../components/StockActionModal";
import { DebitNoteDialog } from "../components/DebitNote";
import { notifyError } from "../components/Toast";
import { expiryMeta, scheduleLabel } from "../lib/stock";
import { formatDate, formatDateTime, formatTime, latestTime } from "../lib/format";

type Filter = "all" | "near" | "expired";

export function StockPage({
  navigate,
  shop,
}: {
  navigate: (route: string) => void;
  shop: ShopSettings;
}) {
  const stock = useFetch<{ today: string; batches: StockBatch[] }>("/stock");
  const low = useFetch<{
    today: string;
    products: LowStockRow[];
    reorderNotSet: LowStockRow[];
    outOfStock: LowStockRow[];
  }>("/stock/low");
  const notes = useFetch<{ returns: SupplierReturn[] }>("/supplier-returns");
  const { catalogue } = useCatalogue();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [action, setAction] = useState<{
    mode: "return" | "writeoff";
    batch: StockBatch;
  } | null>(null);
  const [debit, setDebit] = useState<SupplierReturn | null>(null);
  const [credit, setCredit] = useState<SupplierReturn | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const updatedAt = latestTime([stock.updatedAt, low.updatedAt, notes.updatedAt]);

  const batches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return (stock.data?.batches ?? []).filter((batch) => {
      if (!batch.name.toLowerCase().includes(term) && !batch.batch_no.toLowerCase().includes(term)) {
        return false;
      }
      const meta = expiryMeta(batch.expiry);
      if (filter === "near") return meta.tone === "warn" || meta.tone === "danger";
      if (filter === "expired") return meta.tone === "danger";
      return true;
    });
  }, [stock.data, query, filter]);

  const grouped = useMemo(() => {
    const map = new Map<number, { name: string; packSize: number; unitLabel: string; schedule: string; rows: StockBatch[] }>();
    for (const batch of batches) {
      const existing = map.get(batch.product_id) ?? {
        name: batch.name,
        packSize: batch.pack_size,
        unitLabel: batch.unit_label,
        schedule: batch.schedule,
        rows: [],
      };
      existing.rows.push(batch);
      map.set(batch.product_id, existing);
    }
    return [...map.entries()];
  }, [batches]);

  const totals = useMemo(() => {
    const all = stock.data?.batches ?? [];
    const expired = all.filter((batch) => expiryMeta(batch.expiry).tone === "danger").length;
    const near = all.filter((batch) => {
      const meta = expiryMeta(batch.expiry);
      return meta.tone === "warn";
    }).length;
    const units = all.reduce((sum, batch) => sum + batch.qty_on_hand_base, 0);
    return { expired, near, units, skus: new Set(all.map((b) => b.product_id)).size };
  }, [stock.data]);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    await Promise.all([stock.reload(), low.reload(), notes.reload()]);
    setRefreshing(false);
  }

  async function openNote(id: number) {
    try {
      const result = await api.get<{ return: SupplierReturn }>(`/supplier-returns/${id}`);
      setDebit(result.return);
    } catch (caught) {
      notifyError(caught instanceof Error ? caught.message : "Could not open the debit note");
    }
  }

  async function afterStockAction(created?: SupplierReturn) {
    setAction(null);
    setNotice(
      created
        ? `Debit note ${created.note_no} created. The same batch was reduced.`
        : "Stock was written off and the batch was reduced."
    );
    void refresh();
    if (created) setDebit(created);
  }

  return (
    <div>
      <PageHeader
        title="Stock"
        subtitle="Every row is a batch. FEFO uses the earliest expiry first."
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
            <Button size="sm" onClick={() => navigate("purchases")}>
              <PackagePlus className="h-4 w-4" /> Receive stock
            </Button>
          </>
        }
      />

      <ErrorBanner message={stock.error ?? low.error ?? notes.error} />
      {notice ? (
        <div className="mb-4 rounded-xl border border-ok/20 bg-ok-soft px-3 py-2 text-sm text-ok">
          {notice}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Total units" value={String(totals.units)} hint="base units on hand" />
        <Stat label="Medicines" value={String(totals.skus)} hint="with stock rows" />
        <Stat label="Expiring ≤ 90 days" value={String(totals.near)} tone={totals.near ? "warn" : "neutral"} />
        <Stat label="Expired batches" value={String(totals.expired)} tone={totals.expired ? "danger" : "neutral"} />
      </div>

      <Card className="mt-4 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search medicine or batch…"
              className="pl-9"
            />
          </div>
          <div className="inline-flex rounded-xl border border-line p-0.5">
            {(
              [
                ["all", "All"],
                ["near", "Near expiry"],
                ["expired", "Expired"],
              ] as Array<[Filter, string]>
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setFilter(value)}
                className={`rounded-[9px] px-3 py-1.5 text-xs font-medium ${
                  filter === value ? "bg-accent text-white" : "text-muted hover:bg-paper"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {stock.loading && !stock.data ? (
        <Spinner label="Loading stock" />
      ) : grouped.length === 0 ? (
        <Card className="mt-4 p-8 text-center">
          <p className="text-sm font-medium">No stock rows match</p>
          <p className="mt-1 text-xs text-muted">
            Receive a purchase to create batches, or clear the filters.
          </p>
        </Card>
      ) : (
        <div className="mt-4 space-y-3">
          {grouped.map(([productId, group]) => {
            const units = group.rows.reduce((sum, row) => sum + row.qty_on_hand_base, 0);
            return (
              <Card key={productId} className="overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold">{group.name}</p>
                    <p className="text-[11px] text-muted">
                      {units} {group.unitLabel}(s) across {group.rows.length} batch(es)
                      {group.schedule !== "NONE" ? ` · ${scheduleLabel(group.schedule)}` : ""}
                    </p>
                  </div>
                  <Badge tone={units === 0 ? "danger" : "neutral"}>
                    {formatQty(units, group.packSize, group.unitLabel)}
                  </Badge>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-sm">
                    <thead>
                      <tr className="bg-paper text-[11px] uppercase tracking-wide text-muted">
                        <th className="px-4 py-2 font-semibold">Batch</th>
                        <th className="px-4 py-2 font-semibold">Expiry</th>
                        <th className="px-4 py-2 text-right font-semibold">On hand</th>
                        <th className="px-4 py-2 text-right font-semibold">MRP/pack</th>
                        <th className="px-4 py-2 font-semibold">Supplier</th>
                        <th className="px-4 py-2 font-semibold">Status</th>
                        <th className="px-4 py-2 font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.rows.map((row) => {
                        const meta = expiryMeta(row.expiry);
                        return (
                          <tr key={row.batch_id} className="border-t border-line/70">
                            <td className="px-4 py-2.5 font-medium">{row.batch_no}</td>
                            <td className="px-4 py-2.5">{formatDate(row.expiry)}</td>
                            <td className="num px-4 py-2.5 text-right">
                              {formatQty(row.qty_on_hand_base, row.pack_size, row.unit_label)}
                            </td>
                            <td className="num px-4 py-2.5 text-right">
                              {formatPaise(row.mrp_paise_per_pack)}
                            </td>
                            <td className="px-4 py-2.5 text-muted">{row.supplier_name ?? "—"}</td>
                            <td className="px-4 py-2.5">
                              <Badge tone={meta.tone}>{meta.label}</Badge>
                            </td>
                            <td className="px-4 py-2.5">
                              <div className="flex gap-1">
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setAction({ mode: "return", batch: row })}
                                >
                                  <Undo2 className="h-3.5 w-3.5" /> Return
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => setAction({ mode: "writeoff", batch: row })}
                                >
                                  <Trash2 className="h-3.5 w-3.5 text-danger" /> Write off
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Supplier debit notes</h2>
          <Badge tone="neutral">{notes.data?.returns.length ?? 0}</Badge>
        </div>
        {(notes.data?.returns.length ?? 0) === 0 ? (
          <Card className="p-4 text-xs text-muted">
            No supplier returns yet. Use Return on a batch to create a debit note.
          </Card>
        ) : (
          <Card className="divide-y divide-line">
            {notes.data?.returns.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {entry.note_no} · {entry.supplier_name}
                  </p>
                  <p className="text-[11px] text-muted">
                    {entry.product_name} · batch {entry.batch_no} ·{" "}
                    {formatQty(entry.qty_base, entry.pack_size, entry.unit_label)} ·{" "}
                    {entry.reason} · {formatDateTime(entry.created_at)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={entry.status === "credit_received" ? "ok" : "warn"}>
                    {entry.status === "credit_received" ? "credit received" : "sent"}
                  </Badge>
                  <span className="num text-xs text-muted">
                    {formatPaise(entry.claim_value_paise)}
                  </span>
                  <Button variant="ghost" size="sm" onClick={() => void openNote(entry.id)}>
                    <Printer className="h-3.5 w-3.5" /> Print
                  </Button>
                  {entry.status === "sent" ? (
                    <Button variant="secondary" size="sm" onClick={() => setCredit(entry)}>
                      Credit received
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Out of stock</h2>
          <Badge tone="danger">{low.data?.outOfStock.length ?? 0}</Badge>
        </div>
        {(low.data?.outOfStock.length ?? 0) === 0 ? (
          <Card className="p-4 text-xs text-muted">
            Every stocked medicine has at least one unit available.
          </Card>
        ) : (
          <Card className="divide-y divide-line">
            {low.data?.outOfStock.map((product) => (
              <div
                key={product.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{product.name}</p>
                  <p className="text-[11px] text-muted">
                    {product.reorder_level_base > 0
                      ? `Reorder at ${formatQty(
                          product.reorder_level_base,
                          product.pack_size,
                          product.unit_label
                        )}`
                      : "No reorder level set"}{" "}
                    · 0 {product.unit_label}(s) left
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="danger">out of stock</Badge>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate("purchases")}
                  >
                    Receive
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      <div className="mt-6">
        <h2 className="mb-2 text-sm font-semibold">Below reorder level</h2>
        {(low.data?.products.length ?? 0) === 0 ? (
          <Card className="p-4 text-xs text-muted">
            No medicine is at or below its reorder level.
          </Card>
        ) : (
          <Card className="divide-y divide-line">
            {low.data?.products.map((product) => (
              <div
                key={product.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div>
                  <p className="text-sm font-medium">{product.name}</p>
                  <p className="text-[11px] text-muted">
                    Reorder at{" "}
                    {formatQty(
                      product.reorder_level_base,
                      product.pack_size,
                      product.unit_label
                    )}{" "}
                    · {product.pack_size} {product.unit_label}/pack
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={product.sellable_base === 0 ? "danger" : "warn"}>
                    {product.sellable_base} sellable
                  </Badge>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate("purchases")}
                  >
                    Receive
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      <div className="mt-6">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-semibold">Reorder level not set</h2>
          <Badge tone="neutral">{low.data?.reorderNotSet.length ?? 0}</Badge>
        </div>
        {(low.data?.reorderNotSet.length ?? 0) === 0 ? (
          <Card className="p-4 text-xs text-muted">
            Every stocked medicine has a reorder level.
          </Card>
        ) : (
          <Card className="divide-y divide-line">
            {low.data?.reorderNotSet.map((product) => (
              <div
                key={product.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{product.name}</p>
                  <p className="text-[11px] text-muted">
                    {product.sellable_base} {product.unit_label}(s) sellable ·{" "}
                    {product.pack_size} {product.unit_label}/pack · no reorder level set
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={product.sellable_base === 0 ? "danger" : "neutral"}>
                    {product.sellable_base === 0 ? "out of stock" : "no level"}
                  </Badge>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => navigate("masters")}
                  >
                    Set level
                  </Button>
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      {action ? (
        <StockActionModal
          key={`${action.mode}-${action.batch.batch_id}`}
          mode={action.mode}
          batch={action.batch}
          suppliers={catalogue?.suppliers ?? []}
          onClose={() => setAction(null)}
          onDone={afterStockAction}
        />
      ) : null}

      <DebitNoteDialog detail={debit} shop={shop} onClose={() => setDebit(null)} />

      {credit ? (
        <CreditModal
          key={`credit-${credit.id}`}
          note={credit}
          onClose={() => setCredit(null)}
          onDone={() => {
            setCredit(null);
            notes.reload();
            setNotice("Credit recorded against the supplier balance.");
          }}
        />
      ) : null}
    </div>
  );
}

function CreditModal({
  note,
  onClose,
  onDone,
}: {
  note: SupplierReturn;
  onClose: () => void;
  onDone: () => void;
}) {
  const [amount, setAmount] = useState(
    note.credit_amount_paise ? (note.credit_amount_paise / 100).toFixed(2) : ""
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const rupees = Number(amount || 0);
    if (!Number.isFinite(rupees) || rupees < 0) {
      setError("Enter a valid credit amount.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.patch(`/supplier-returns/${note.id}/credit`, {
        creditAmountPaise: Math.round(rupees * 100),
      });
      onDone();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not record credit";
      setError(message);
      notifyError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={`Credit for ${note.note_no}`}>
      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-paper p-3 text-xs text-muted">
          <p>
            Supplier: <span className="text-ink">{note.supplier_name}</span>
          </p>
          <p>
            Supplier balance:{" "}
            <span className="num text-ink">{formatPaise(note.supplier_balance_paise)}</span>
          </p>
          <p>
            Claim value:{" "}
            <span className="num text-ink">{formatPaise(note.claim_value_paise)}</span>
          </p>
        </div>
        <Field label="Credit amount (₹)" hint="optional; leave blank for no money credited">
          <Input
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
          />
        </Field>
        <ErrorBanner message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            Mark credit received
          </Button>
        </div>
      </div>
    </Modal>
  );
}
