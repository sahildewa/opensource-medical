import { useMemo } from "react";
import { createPortal } from "react-dom";
import { Printer } from "lucide-react";
import type { ShopSettings, SupplierReturn } from "../types";
import { formatPaise } from "../../shared/money";
import { formatQty } from "../../shared/units";
import { formatDate, formatDateTime } from "../lib/format";
import { Button, Modal } from "./ui";

function DebitNoteView({
  detail,
  shop,
}: {
  detail: SupplierReturn;
  shop: ShopSettings;
}) {
  return (
    <div className="invoice-a4">
      <div className="mb-6 flex items-start justify-between gap-6">
        <div>
          <p className="text-lg font-semibold">{shop.shop_name || "MediStore Pharmacy"}</p>
          {shop.shop_address ? <p className="whitespace-pre-line">{shop.shop_address}</p> : null}
          {shop.shop_phone ? <p>Phone: {shop.shop_phone}</p> : null}
          {shop.shop_gstin ? <p>GSTIN: {shop.shop_gstin}</p> : null}
        </div>
        <div className="text-right">
          <p className="text-base font-semibold">DEBIT NOTE</p>
          <p>Note no: {detail.note_no}</p>
          <p>Date: {formatDateTime(detail.created_at)}</p>
          <p>Status: {detail.status === "credit_received" ? "Credit received" : "Sent"}</p>
        </div>
      </div>

      <div className="mb-4">
        <p className="font-semibold">To supplier</p>
        <p>{detail.supplier_name}</p>
        {detail.supplier_address ? <p>{detail.supplier_address}</p> : null}
        {detail.supplier_phone ? <p>Phone: {detail.supplier_phone}</p> : null}
        {detail.supplier_gstin ? <p>GSTIN: {detail.supplier_gstin}</p> : null}
      </div>

      <table>
        <thead>
          <tr>
            <th>Medicine</th>
            <th>Batch / expiry</th>
            <th className="right">Quantity</th>
            <th>Reason</th>
            <th className="right">Claim value</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>{detail.product_name}</td>
            <td>
              {detail.batch_no}
              <br />
              <span className="text-[10px]">exp {formatDate(detail.expiry)}</span>
            </td>
            <td className="right">
              {formatQty(detail.qty_base, detail.pack_size, detail.unit_label)}
            </td>
            <td>{detail.reason}</td>
            <td className="right">{formatPaise(detail.claim_value_paise)}</td>
          </tr>
        </tbody>
      </table>

      {detail.note ? <p className="mt-3 text-[11px]">Note: {detail.note}</p> : null}

      <div className="mt-4 ml-auto w-72">
        <div className="flex justify-between">
          <span>Claim value</span>
          <span>{formatPaise(detail.claim_value_paise)}</span>
        </div>
        <div className="flex justify-between">
          <span>Credit received</span>
          <span>
            {detail.credit_amount_paise === null
              ? "—"
              : formatPaise(detail.credit_amount_paise)}
          </span>
        </div>
      </div>

      <div className="mt-10 flex justify-between text-[11px]">
        <p>Prepared by: {detail.user_name ?? "—"}</p>
        <p className="border-t border-black/40 pt-1">Supplier acknowledgement</p>
      </div>

      <p className="mt-6 border-t border-black/20 pt-3 text-[11px]">
        Stock returned against the batch above. Debit note {detail.note_no}.
      </p>
    </div>
  );
}

export function DebitNoteDialog({
  detail,
  shop,
  onClose,
}: {
  detail: SupplierReturn | null;
  shop: ShopSettings;
  onClose: () => void;
}) {
  const printNode = useMemo(() => {
    if (!detail) return null;
    return createPortal(
      <div id="print-area">
        <DebitNoteView detail={detail} shop={shop} />
      </div>,
      document.body
    );
  }, [detail, shop]);

  if (!detail) return null;

  return (
    <>
      {printNode}
      <Modal open onClose={onClose} title={`Debit note ${detail.note_no}`} wide>
        <div className="mb-4 flex justify-end">
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" /> Print debit note
          </Button>
        </div>
        <div className="max-h-[65vh] overflow-auto rounded-xl border border-line bg-paper p-3">
          <div className="mx-auto w-fit bg-white p-3 shadow-sm">
            <DebitNoteView detail={detail} shop={shop} />
          </div>
        </div>
      </Modal>
    </>
  );
}
