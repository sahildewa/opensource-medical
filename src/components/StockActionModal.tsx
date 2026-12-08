import { useState } from "react";
import { api } from "../api";
import {
  PURCHASE_RETURN_REASONS,
  validateStockQty,
  WRITEOFF_REASONS,
} from "../../shared/returns";
import { formatQty } from "../../shared/units";
import type { StockBatch, Supplier, SupplierReturn } from "../types";
import { useFieldErrors } from "../lib/formErrors";
import { Button, Field, Input, Modal, Select, Textarea } from "./ui";
import { ConfirmDialog, type ConfirmationInput } from "./ConfirmDialog";

export function StockActionModal({
  mode,
  batch,
  suppliers,
  onClose,
  onDone,
}: {
  mode: "return" | "writeoff";
  batch: StockBatch;
  suppliers: Supplier[];
  onClose: () => void;
  onDone: (created?: SupplierReturn) => void | Promise<void>;
}) {
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState(mode === "writeoff" ? "Expired" : "Expired");
  const [supplierId, setSupplierId] = useState(
    batch.supplier_id ? String(batch.supplier_id) : ""
  );
  const [note, setNote] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { errors, show } = useFieldErrors();

  const isReturn = mode === "return";
  const reasons = isReturn ? PURCHASE_RETURN_REASONS : WRITEOFF_REASONS;

  function requestConfirm() {
    const found: Record<string, string> = {};
    const parsed = Number(qty);
    const problem = validateStockQty(
      Number.isInteger(parsed) ? parsed : 0,
      batch.qty_on_hand_base
    );
    if (problem) found.qty = problem;
    if (isReturn && !supplierId) found.supplier = "Choose the supplier.";
    if (!reason) found.reason = "Choose a reason.";
    if (!show(found)) return;
    setConfirmOpen(true);
  }

  async function perform({ secret, reason: confirmReason }: ConfirmationInput) {
    const body = {
      batchId: batch.batch_id,
      qtyBase: Math.trunc(Number(qty)),
      note: note.trim() || undefined,
      secret,
      reason: confirmReason,
      ...(isReturn
        ? { supplierId: Number(supplierId), returnReason: reason }
        : { stockReason: reason }),
    };
    const result = await api.post<{ return?: SupplierReturn }>(
      isReturn ? "/supplier-returns" : "/writeoffs",
      body
    );
    setConfirmOpen(false);
    await onDone(result.return);
  }

  return (
    <>
      <Modal
        open
        onClose={onClose}
        title={isReturn ? "Return stock to supplier" : "Write off stock"}
      >
        <div className="space-y-3">
          <div className="rounded-xl border border-line bg-paper p-3 text-xs">
            <p className="font-medium text-ink">{batch.name}</p>
            <p className="mt-0.5 text-muted">
              Batch {batch.batch_no} · expiry {batch.expiry} ·{" "}
              {formatQty(batch.qty_on_hand_base, batch.pack_size, batch.unit_label)} on hand
            </p>
          </div>

          <Field label="Quantity" required hint={`base units, max ${batch.qty_on_hand_base}`} error={errors.qty}>
            <Input
              inputMode="numeric"
              value={qty}
              onChange={(event) => setQty(event.target.value.replace(/\D/g, ""))}
              autoFocus
            />
          </Field>

          {isReturn ? (
            <Field label="Supplier" required error={errors.supplier}>
              <Select value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
                <option value="">Choose a supplier</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={supplier.id}>
                    {supplier.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}

          <Field label="Reason" required error={errors.reason}>
            <Select value={reason} onChange={(event) => setReason(event.target.value)}>
              {reasons.map((entry) => (
                <option key={entry} value={entry}>
                  {entry}
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Note">
            <Textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder={isReturn ? "Debit note reference or supplier contact…" : "What happened?"}
            />
          </Field>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button variant={isReturn ? "primary" : "danger"} onClick={requestConfirm}>
              {isReturn ? "Create debit note" : "Write off"}
            </Button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        key={confirmOpen ? "stock-open" : "stock-closed"}
        open={confirmOpen}
        title={isReturn ? "Confirm supplier return" : "Confirm stock write-off"}
        description={
          isReturn
            ? "The same batch is reduced immediately and a numbered debit note is created. This cannot be undone."
            : "The stock leaves this batch immediately and the loss is recorded. This cannot be undone."
        }
        confirmLabel={isReturn ? "Return stock" : "Write off"}
        onClose={() => setConfirmOpen(false)}
        onConfirm={perform}
      />
    </>
  );
}
