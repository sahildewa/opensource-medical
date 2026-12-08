import { useState, type FormEvent } from "react";
import { Ban, Printer, RefreshCw, Search, Undo2 } from "lucide-react";
import { api } from "../api";
import { useFetch } from "../hooks";
import { formatPaise } from "../../shared/money";
import { formatQty } from "../../shared/units";
import { SALE_TYPES, saleTypeLabel, type SaleType } from "../../shared/saleType";
import type { Role, SaleDetail, SaleListItem, ShopSettings } from "../types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  Field,
  Input,
  Modal,
  PageHeader,
  Spinner,
  TableWrap,
  Td,
  Th,
} from "../components/ui";
import { ReceiptDialog } from "../components/Receipt";
import { ConfirmDialog, type ConfirmationInput } from "../components/ConfirmDialog";
import { notifyError } from "../components/Toast";
import { scrollToFirstError } from "../lib/formErrors";
import { canReturn } from "../authz";
import { formatDateTime } from "../lib/format";

export function SalesPage({
  role,
  shop,
  navigate,
}: {
  role: Role;
  shop: ShopSettings;
  navigate: (route: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [date, setDate] = useState("");
  const [type, setType] = useState<"" | SaleType>("");
  const [filters, setFilters] = useState({ q: "", date: "", type: "" });
  const params = new URLSearchParams({ q: filters.q, date: filters.date, type: filters.type });
  const list = useFetch<{ sales: SaleListItem[] }>(`/sales?${params.toString()}`);

  const [detail, setDetail] = useState<SaleDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<SaleDetail | null>(null);
  const [returnQty, setReturnQty] = useState<Record<number, string>>({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [returnError, setReturnError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function openBill(id: number, forCancel = false) {
    setDetailError(null);
    setActionError(null);
    setReturnError(null);
    setNotice(null);
    setReturnQty({});
    setReason("");
    try {
      const result = await api.get<SaleDetail>(`/sales/${id}`);
      setDetail(result);
      if (forCancel) setCancelOpen(true);
    } catch (caught) {
      setDetailError(caught instanceof Error ? caught.message : "Could not open bill");
    }
  }

  function submitFilters(event: FormEvent) {
    event.preventDefault();
    setFilters({ q: query.trim(), date, type });
  }

  async function submitReturn() {
    if (!detail) return;
    const items = Object.entries(returnQty)
      .map(([id, value]) => ({ saleItemId: Number(id), qtyBase: Math.trunc(Number(value)) }))
      .filter((item) => Number.isFinite(item.qtyBase) && item.qtyBase > 0);
    if (items.length === 0) {
      const message = "Enter a return quantity on at least one line.";
      setReturnError(message);
      notifyError(message);
      scrollToFirstError();
      return;
    }
    setBusy(true);
    setActionError(null);
    setReturnError(null);
    try {
      const result = await api.post<SaleDetail>(`/sales/${detail.sale.id}/return`, {
        items,
        reason: reason || undefined,
      });
      setDetail(result);
      setReturnQty({});
      setReason("");
      setNotice("Return recorded. The same batch was restored and the refund is shown.");
      list.reload();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not record return";
      setActionError(message);
      notifyError(message);
    } finally {
      setBusy(false);
    }
  }

  async function cancelBill({ secret, reason: cancelReason }: ConfirmationInput) {
    if (!detail) return;
    setBusy(true);
    setActionError(null);
    try {
      const result = await api.post<SaleDetail>(`/sales/${detail.sale.id}/cancel`, {
        reason: cancelReason,
        secret,
      });
      setDetail(result);
      setNotice("Bill cancelled. Stock was restored to the original batches.");
      setCancelOpen(false);
      list.reload();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not cancel bill";
      setActionError(message);
      notifyError(message);
      throw caught;
    } finally {
      setBusy(false);
    }
  }

  const allowActions = canReturn(role);
  const due =
    detail?.sale.total_paise !== undefined
      ? detail.sale.total_paise -
        detail.payments.reduce((sum, payment) => sum + payment.amount_paise, 0)
      : 0;

  return (
    <div>
      <PageHeader
        title="Sales"
        subtitle="Bills, returns and cancellations. Every stock change is in the ledger."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => list.reload()}>
              <RefreshCw className="h-4 w-4" /> Refresh
            </Button>
            <Button size="sm" onClick={() => navigate("billing")}>
              New bill
            </Button>
          </>
        }
      />

      <ErrorBanner message={list.error ?? detailError} />
      {notice ? (
        <div className="mb-4 rounded-xl border border-ok/20 bg-ok-soft px-3 py-2 text-sm text-ok">
          {notice}
        </div>
      ) : null}

      <Card className="mb-4 p-3">
        <form onSubmit={submitFilters} className="flex flex-wrap items-end gap-2">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Bill number or patient name…"
              className="pl-9"
            />
          </div>
          <div className="w-40">
            <Input
              type="date"
              value={date}
              onChange={(event) => setDate(event.target.value)}
              aria-label="Filter by date"
            />
          </div>
          <div className="w-40">
            <select
              value={type}
              onChange={(event) => setType(event.target.value as "" | SaleType)}
              aria-label="Filter by sale type"
              className="h-11 w-full rounded-[10px] border border-line bg-surface px-3 text-sm focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
            >
              <option value="">All sale types</option>
              {SALE_TYPES.map((entry) => (
                <option key={entry.value} value={entry.value}>
                  {entry.label}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="secondary">
            Filter
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setQuery("");
              setDate("");
              setType("");
              setFilters({ q: "", date: "", type: "" });
            }}
          >
            Today / all
          </Button>
          <span className="ml-auto text-[11px] text-muted">
            Showing up to 100 bills
          </span>
        </form>
      </Card>

      {list.loading && !list.data ? (
        <Spinner label="Loading bills" />
      ) : (list.data?.sales.length ?? 0) === 0 ? (
        <Card>
          <EmptyState
            title="No bills found"
            description="Change the filter or create a new bill."
            action={<Button onClick={() => navigate("billing")}>New bill</Button>}
          />
        </Card>
      ) : (
        <TableWrap>
          <thead>
            <tr>
              <Th>Bill</Th>
              <Th>When</Th>
              <Th>Customer / patient</Th>
              <Th>Type</Th>
              <Th className="text-right">Items</Th>
              <Th className="text-right">Total</Th>
              <Th className="text-right">Due</Th>
              <Th>Payment</Th>
              <Th>Status</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {list.data?.sales.map((sale) => (
              <tr key={sale.id} className="hover:bg-paper/60">
                <Td className="font-medium">{sale.bill_no}</Td>
                <Td className="text-muted">{formatDateTime(sale.created_at)}</Td>
                <Td>
                  {sale.customer_name ?? "Walk-in"}
                  {sale.patient_name ? (
                    <span className="block text-[11px] text-muted">{sale.patient_name}</span>
                  ) : null}
                </Td>
                <Td>
                  <Badge tone={sale.sale_type === "counter" ? "neutral" : "accent"}>
                    {saleTypeLabel(sale.sale_type)}
                  </Badge>
                </Td>
                <Td className="num text-right">{sale.item_count}</Td>
                <Td className="num text-right font-medium">{formatPaise(sale.total_paise)}</Td>
                <Td className="num text-right">
                  {sale.due_paise > 0 ? formatPaise(sale.due_paise) : "—"}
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
                <Td>
                  <Badge tone={sale.status === "cancelled" ? "danger" : "neutral"}>
                    {sale.status}
                  </Badge>
                </Td>
                <Td className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button variant="secondary" size="sm" onClick={() => void openBill(sale.id)}>
                      Open
                    </Button>
                    {allowActions && sale.status === "completed" ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void openBill(sale.id, true)}
                        aria-label={`Cancel ${sale.bill_no}`}
                      >
                        <Ban className="h-3.5 w-3.5 text-danger" />
                      </Button>
                    ) : null}
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      )}

      <Modal
        open={detail !== null}
        onClose={() => setDetail(null)}
        title={detail ? `Bill ${detail.sale.bill_no}` : "Bill"}
        wide
      >
        {detail ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone={detail.sale.status === "cancelled" ? "danger" : "ok"}>
                  {detail.sale.status}
                </Badge>
                <Badge
                  tone={
                    detail.sale.payment_status === "paid"
                      ? "ok"
                      : detail.sale.payment_status === "partial"
                        ? "warn"
                        : "danger"
                  }
                >
                  {detail.sale.payment_status}
                </Badge>
                <span className="text-xs text-muted">
                  {formatDateTime(detail.sale.created_at)} · {detail.sale.cashier_name ?? "staff"}
                </span>
              </div>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" onClick={() => setReceipt(detail)}>
                  <Printer className="h-4 w-4" /> Print
                </Button>
                {allowActions && detail.sale.status === "completed" ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setCancelOpen(true)}
                    loading={busy}
                  >
                    <Ban className="h-4 w-4" /> Cancel bill
                  </Button>
                ) : null}
              </div>
            </div>

            {detail.cancellation ? (
              <div className="rounded-xl border border-danger/20 bg-danger-soft p-3 text-xs text-danger">
                <p className="font-semibold">Cancelled sale</p>
                <p className="mt-0.5">{detail.cancellation.reason}</p>
                <p className="mt-1">
                  Refunded {formatPaise(detail.cancellation.refund_paise)} · credit reversed{" "}
                  {formatPaise(detail.cancellation.due_reversed_paise)}
                  {detail.cancellation.payment_methods
                    ? ` · ${detail.cancellation.payment_methods}`
                    : ""}
                </p>
              </div>
            ) : null}

            <div className="grid gap-2 text-xs text-muted sm:grid-cols-2">
              <p>Customer: <span className="text-ink">{detail.sale.customer_name ?? "Walk-in"}</span></p>
              <p>Sale type: <span className="text-ink">{saleTypeLabel(detail.sale.sale_type)}</span></p>
              <p>Patient: <span className="text-ink">{detail.sale.patient_name ?? "—"}</span></p>
              <p>Doctor: <span className="text-ink">{detail.sale.doctor_name ?? "—"}</span></p>
              <p>Prescription: <span className="text-ink">{detail.sale.prescription_no ?? "—"}</span></p>
              {detail.sale.delivery_address ? (
                <p>Deliver to: <span className="text-ink">{detail.sale.delivery_address}</span></p>
              ) : null}
              {detail.sale.delivery_charge_paise > 0 ? (
                <p>
                  Delivery charge:{" "}
                  <span className="text-ink">{formatPaise(detail.sale.delivery_charge_paise)}</span>
                </p>
              ) : null}
            </div>

            <TableWrap>
              <thead>
                <tr>
                  <Th>Medicine</Th>
                  <Th>Batch / expiry</Th>
                  <Th className="text-right">Qty</Th>
                  <Th className="text-right">Total</Th>
                  <Th className="text-right">Returned</Th>
                  {allowActions && detail.sale.status === "completed" ? <Th>Return now</Th> : null}
                </tr>
              </thead>
              <tbody>
                {detail.items.map((item) => {
                  const remaining = item.qty_base - item.returned_qty_base;
                  return (
                    <tr key={item.id}>
                      <Td>
                        <p className="font-medium">{item.product_name}</p>
                        {item.schedule !== "NONE" ? (
                          <Badge tone="warn">{item.schedule}</Badge>
                        ) : null}
                      </Td>
                      <Td className="text-xs text-muted">
                        {item.batch_no}
                        <br />
                        exp {item.expiry}
                      </Td>
                      <Td className="num text-right">
                        {formatQty(item.qty_base, item.pack_size, "unit")}
                      </Td>
                      <Td className="num text-right">{formatPaise(item.line_total_paise)}</Td>
                      <Td className="num text-right">{item.returned_qty_base || "—"}</Td>
                      {allowActions && detail.sale.status === "completed" ? (
                        <Td>
                          {remaining > 0 ? (
                            <div className="flex items-center gap-1">
                              <Input
                                inputMode="numeric"
                                value={returnQty[item.id] ?? ""}
                                onChange={(event) =>
                                  setReturnQty((current) => ({
                                    ...current,
                                    [item.id]: event.target.value,
                                  }))
                                }
                                className="h-9 w-20"
                                placeholder="0"
                                aria-label={`Return quantity for ${item.product_name}`}
                              />
                              <span className="text-[10px] text-muted">/ {remaining}</span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted">Fully returned</span>
                          )}
                        </Td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>

            <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
              <div className="flex justify-between text-muted">
                <span>Taxable</span>
                <span className="num">{formatPaise(detail.sale.subtotal_paise)}</span>
              </div>
              <div className="flex justify-between text-muted">
                <span>GST</span>
                <span className="num">{formatPaise(detail.sale.tax_paise)}</span>
              </div>
              {detail.sale.delivery_charge_paise > 0 ? (
                <div className="flex justify-between text-muted">
                  <span>Delivery charge</span>
                  <span className="num">{formatPaise(detail.sale.delivery_charge_paise)}</span>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-line pt-1 font-semibold">
                <span>Total</span>
                <span className="num">{formatPaise(detail.sale.total_paise)}</span>
              </div>
              {detail.payments.map((payment) => (
                <div key={payment.id} className="flex justify-between text-xs text-muted">
                  <span>Paid ({payment.method})</span>
                  <span className="num">{formatPaise(payment.amount_paise)}</span>
                </div>
              ))}
              {due > 0 ? (
                <div className="flex justify-between text-xs font-medium text-danger">
                  <span>Balance due</span>
                  <span className="num">{formatPaise(due)}</span>
                </div>
              ) : null}
            </div>

            {detail.schedule.length > 0 ? (
              <div className="rounded-xl border border-warn/20 bg-warn-soft p-3 text-xs">
                <p className="font-semibold text-warn">Schedule register</p>
                {detail.schedule.map((entry) => (
                  <p key={entry.id} className="mt-0.5 text-warn/90">
                    {entry.register_no} · {entry.schedule} · qty {entry.qty_base} ·{" "}
                    {entry.prescriber_name ?? "—"} ({entry.prescriber_reg_no ?? "—"})
                  </p>
                ))}
              </div>
            ) : null}

            {allowActions && detail.sale.status === "completed" ? (
              <div className="rounded-xl border border-line p-3">
                <p className="text-sm font-medium">Sales return</p>
                <p className="mt-0.5 text-[11px] text-muted">
                  Enter quantities above. Stock returns to the same batch; the refund is
                  calculated pro-rata.
                </p>
                {returnError ? (
                  <p
                    data-field-error=""
                    className="mt-1 text-[11px] font-medium text-danger"
                  >
                    {returnError}
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="min-w-[200px] flex-1">
                    <Field label="Reason">
                      <Input
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder="Customer changed medicine…"
                      />
                    </Field>
                  </div>
                  <Button onClick={() => void submitReturn()} loading={busy}>
                    <Undo2 className="h-4 w-4" /> Record return
                  </Button>
                </div>
              </div>
            ) : null}

            <ErrorBanner message={actionError} />
          </div>
        ) : null}
      </Modal>

      <ReceiptDialog detail={receipt} shop={shop} onClose={() => setReceipt(null)} />

      <ConfirmDialog
        key={cancelOpen ? `cancel-${detail?.sale.id ?? "bill"}` : "closed"}
        open={cancelOpen}
        title={detail ? `Cancel bill ${detail.sale.bill_no}?` : "Cancel bill"}
        description="Every unit that has not already been returned is put back in its original batch, and the bill is marked CANCELLED. The bill is never deleted here."
        confirmLabel="Cancel sale"
        onClose={() => setCancelOpen(false)}
        onConfirm={cancelBill}
      />

    </div>
  );
}
