import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import type { Sale, SaleDetail, SaleItem, ShopSettings } from "../types";
import { formatPaise } from "../../shared/money";
import { saleTypeLabel } from "../../shared/saleType";
import { formatDateTime } from "../lib/format";
import { Modal, Button } from "./ui";

function taxGroups(detail: SaleDetail) {
  const map = new Map<number, { taxable: number; tax: number }>();
  for (const item of detail.items) {
    const existing = map.get(item.tax_rate_bps) ?? { taxable: 0, tax: 0 };
    existing.taxable += item.line_total_paise - item.tax_paise;
    existing.tax += item.tax_paise;
    map.set(item.tax_rate_bps, existing);
  }
  return [...map.entries()].sort((a, b) => a[0] - b[0]);
}

/**
 * The customer line: "Name (phone)", the phone alone, or "Walk-in".
 * A walk-in name/phone is typed at the counter and lives on the sale only.
 */
function customerLabel(sale: Sale): string {
  const name = sale.customer_name?.trim() || null;
  const phone = sale.customer_phone?.trim() || null;
  if (name && phone) return `${name} (${phone})`;
  return name ?? phone ?? "Walk-in";
}

/** The medicine type on the bill: "tablet" is shown as "Tablet". */
function typeLabel(item: SaleItem): string {
  const label = item.unit_label?.trim();
  if (!label) return "—";
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function ReceiptView({
  detail,
  shop,
  format,
}: {
  detail: SaleDetail;
  shop: ShopSettings;
  format: "80mm" | "a4";
}) {
  const { sale, items, payments } = detail;
  const groups = taxGroups(detail);
  const isA4 = format === "a4";

  return (
    <div className={isA4 ? "invoice-a4" : "receipt-80"}>
      <div className={isA4 ? "mb-6 flex items-start justify-between gap-6" : "text-center"}>
        <div>
          <p className={isA4 ? "text-lg font-semibold" : "text-sm font-bold"}>
            {shop.shop_name || "MediStore Pharmacy"}
          </p>
          {shop.shop_address ? <p className="whitespace-pre-line">{shop.shop_address}</p> : null}
          {shop.shop_phone ? <p>Phone: {shop.shop_phone}</p> : null}
          {shop.shop_gstin ? <p>GSTIN: {shop.shop_gstin}</p> : null}
          {shop.shop_drug_license ? <p>Drug licence: {shop.shop_drug_license}</p> : null}
        </div>
        {isA4 ? (
          <div className="text-right">
            <p className="text-base font-semibold">TAX INVOICE</p>
            <p>Bill no: {sale.bill_no}</p>
            <p>Date: {formatDateTime(sale.created_at)}</p>
            <p>Cashier: {sale.cashier_name ?? "—"}</p>
          </div>
        ) : null}
      </div>

      {!isA4 ? (
        <div className="mb-1 border-y border-dashed border-black/40 py-1">
          <p>Bill: {sale.bill_no}</p>
          <p>Date: {formatDateTime(sale.created_at)}</p>
          <p>Cashier: {sale.cashier_name ?? "—"}</p>
        </div>
      ) : null}

      <p>Customer: {customerLabel(sale)}</p>
      {sale.sale_type && sale.sale_type !== "counter" ? (
        <p>Sale type: {saleTypeLabel(sale.sale_type)}</p>
      ) : null}
      {sale.delivery_address ? <p>Deliver to: {sale.delivery_address}</p> : null}
      {sale.patient_name ? <p>Patient: {sale.patient_name}</p> : null}
      {sale.doctor_name ? (
        <p>
          Doctor: {sale.doctor_name}
          {sale.doctor_reg_no ? ` (${sale.doctor_reg_no})` : ""}
        </p>
      ) : null}
      {sale.prescription_no ? <p>Prescription: {sale.prescription_no}</p> : null}

      <table className={isA4 ? "mt-4" : "mt-2"}>
        <thead>
          <tr>
            <th>Item</th>
            <th className="type-col">Type</th>
            <th>Batch</th>
            <th className="right">Qty</th>
            <th className="right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id} className="align-top">
              <td>
                {item.product_name}
                {item.schedule !== "NONE" ? ` [${item.schedule}]` : ""}
              </td>
              <td className="type-col">{typeLabel(item)}</td>
              <td>{item.batch_no}</td>
              <td className="right">
                {item.qty_packs > 0 ? `${item.qty_packs}p` : ""}
                {item.qty_loose > 0 ? ` ${item.qty_loose}u` : ""}
                {item.qty_packs === 0 && item.qty_loose === 0 ? item.qty_base : ""}
              </td>
              <td className="right">{formatPaise(item.line_total_paise)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className={isA4 ? "mt-4 ml-auto w-72" : "mt-2 border-t border-dashed border-black/40 pt-1"}>
        <div className="flex justify-between">
          <span>Taxable value</span>
          <span>{formatPaise(sale.subtotal_paise)}</span>
        </div>
        {groups.map(([rate, amounts]) => (
          <div key={rate} className="flex justify-between">
            <span>GST @ {rate / 100}%</span>
            <span>{formatPaise(amounts.tax)}</span>
          </div>
        ))}
        {sale.discount_paise > 0 ? (
          <div className="flex justify-between">
            <span>Discount / round-off</span>
            <span>-{formatPaise(sale.discount_paise)}</span>
          </div>
        ) : null}
        {sale.delivery_charge_paise > 0 ? (
          <div className="flex justify-between">
            <span>Delivery charge (incl. GST)</span>
            <span>{formatPaise(sale.delivery_charge_paise)}</span>
          </div>
        ) : null}
        <div className="mt-1 flex justify-between border-t border-black/40 pt-1 text-[13px] font-bold">
          <span>Total</span>
          <span>{formatPaise(sale.total_paise)}</span>
        </div>
        {payments.map((payment) => (
          <div key={payment.id} className="flex justify-between text-[11px]">
            <span>Paid ({payment.method})</span>
            <span>{formatPaise(payment.amount_paise)}</span>
          </div>
        ))}
        {sale.payment_status !== "paid" ? (
          <div className="flex justify-between text-[11px]">
            <span>Balance due</span>
            <span>
              {formatPaise(
                sale.total_paise -
                  payments.reduce((sum, payment) => sum + payment.amount_paise, 0)
              )}
            </span>
          </div>
        ) : null}
      </div>

      {detail.schedule.length > 0 ? (
        <div className="mt-2 border-t border-dashed border-black/40 pt-1 text-[10px]">
          <p className="font-semibold">Schedule register</p>
          {detail.schedule.map((entry) => (
            <p key={entry.id}>
              {entry.register_no} · {entry.schedule} · Qty {entry.qty_base} · Prescriber:{" "}
              {entry.prescriber_name ?? "—"} ({entry.prescriber_reg_no ?? "—"})
            </p>
          ))}
        </div>
      ) : null}

      <p className={isA4 ? "mt-6 border-t border-black/20 pt-3 text-[11px]" : "mt-2 border-t border-dashed border-black/40 pt-1 text-center text-[10px]"}>
        {shop.receipt_footer || "Thank you. Get well soon."}
      </p>
      {sale.status === "cancelled" ? (
        <p className="mt-1 text-center font-bold">*** CANCELLED ***</p>
      ) : null}
    </div>
  );
}

export function ReceiptDialog({
  detail,
  shop,
  onClose,
}: {
  detail: SaleDetail | null;
  shop: ShopSettings;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<"80mm" | "a4">("80mm");
  const printNode = useMemo(() => {
    if (!detail) return null;
    return createPortal(
      <div id="print-area">
        <ReceiptView detail={detail} shop={shop} format={format} />
      </div>,
      document.body
    );
  }, [detail, shop, format]);

  if (!detail) return null;

  return (
    <>
      {printNode}
      <Modal open onClose={onClose} title={`Bill ${detail.sale.bill_no}`} wide>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="inline-flex rounded-xl border border-line p-0.5">
            <button
              type="button"
              onClick={() => setFormat("80mm")}
              className={`rounded-[9px] px-3 py-1.5 text-xs font-medium ${
                format === "80mm" ? "bg-accent text-white" : "text-muted"
              }`}
            >
              80 mm receipt
            </button>
            <button
              type="button"
              onClick={() => setFormat("a4")}
              className={`rounded-[9px] px-3 py-1.5 text-xs font-medium ${
                format === "a4" ? "bg-accent text-white" : "text-muted"
              }`}
            >
              A4 invoice
            </button>
          </div>
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print
          </Button>
        </div>
        <div className="max-h-[65vh] overflow-auto rounded-xl border border-line bg-paper p-3">
          <div className="mx-auto w-fit bg-white p-3 shadow-sm">
            <ReceiptView detail={detail} shop={shop} format={format} />
          </div>
        </div>
      </Modal>
    </>
  );
}
