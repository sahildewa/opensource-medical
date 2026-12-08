import { useState } from "react";
import { api } from "../api";
import { notifyError } from "./Toast";
import { useFieldErrors } from "../lib/formErrors";
import type { Supplier } from "../types";
import { Button, ErrorBanner, Field, Input, Modal, Textarea } from "./ui";

/**
 * Create or edit a supplier. Shared by Catalogue and the New purchase popup so
 * a supplier can be added without leaving the bill being entered.
 */
export function SupplierForm({
  open,
  value,
  onClose,
  onSaved,
}: {
  open: boolean;
  value: Supplier | null;
  onClose: () => void;
  onSaved: (supplier: Supplier) => void | Promise<void>;
}) {
  const [name, setName] = useState(value?.name ?? "");
  const [phone, setPhone] = useState(value?.phone ?? "");
  const [gstin, setGstin] = useState(value?.gstin ?? "");
  const [address, setAddress] = useState(value?.address ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { errors, show } = useFieldErrors();

  async function save() {
    if (!show(name.trim() ? {} : { name: "Enter the supplier name." })) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        name: name.trim(),
        phone: phone.trim() || undefined,
        gstin: gstin.trim() || undefined,
        address: address.trim() || undefined,
      };
      if (value) {
        await api.patch(`/suppliers/${value.id}`, body);
        await onSaved({
          ...value,
          name: body.name,
          phone: body.phone ?? null,
          gstin: body.gstin ?? null,
          address: body.address ?? null,
        });
      } else {
        const created = await api.post<{ id: number }>("/suppliers", body);
        await onSaved({
          id: created.id,
          name: body.name,
          phone: body.phone ?? null,
          gstin: body.gstin ?? null,
          address: body.address ?? null,
          is_active: 1,
          created_at: new Date().toISOString(),
        });
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not save supplier";
      setError(message);
      notifyError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={value ? "Edit supplier" : "New supplier"}>
      <div className="space-y-3">
        <Field label="Name" required error={errors.name}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Phone">
            <Input value={phone} onChange={(event) => setPhone(event.target.value)} />
          </Field>
          <Field label="GSTIN">
            <Input value={gstin} onChange={(event) => setGstin(event.target.value)} />
          </Field>
        </div>
        <Field label="Address">
          <Textarea value={address} onChange={(event) => setAddress(event.target.value)} />
        </Field>
        <ErrorBanner message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy}>
            Save supplier
          </Button>
        </div>
      </div>
    </Modal>
  );
}
