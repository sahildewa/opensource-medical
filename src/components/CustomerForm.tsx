import { useState } from "react";
import { api } from "../api";
import { notifyError } from "./Toast";
import { useFieldErrors } from "../lib/formErrors";
import type { Customer } from "../types";
import { Button, ErrorBanner, Field, Input, Modal, Textarea } from "./ui";

/**
 * Create or edit a customer. Shared by Catalogue and Billing so a new customer
 * can be added while a part-payment or delivery bill is being entered.
 */
export function CustomerForm({
  open,
  value,
  showCredit = true,
  onClose,
  onSaved,
}: {
  open: boolean;
  value: Customer | null;
  showCredit?: boolean;
  onClose: () => void;
  onSaved: (customer: Customer) => void | Promise<void>;
}) {
  const [name, setName] = useState(value?.name ?? "");
  const [phone, setPhone] = useState(value?.phone ?? "");
  const [address, setAddress] = useState(value?.address ?? "");
  const [credit, setCredit] = useState(
    value ? (value.credit_limit_paise / 100).toFixed(2) : "0"
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { errors, show } = useFieldErrors();

  async function save() {
    const found: Record<string, string> = {};
    if (!name.trim()) found.name = "Enter the customer name.";
    if (phone.trim() && phone.replace(/\D/g, "").length < 6) {
      found.phone = "Enter a valid phone number.";
    }
    if (!show(found)) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        name: name.trim(),
        phone: phone.trim() || undefined,
        address: address.trim() || undefined,
        creditLimitPaise: Math.max(0, Math.round(Number(credit) * 100) || 0),
      };
      if (value) {
        await api.patch(`/customers/${value.id}`, body);
        await onSaved({
          ...value,
          name: body.name,
          phone: body.phone ?? null,
          address: body.address ?? null,
          credit_limit_paise: body.creditLimitPaise,
        });
      } else {
        const created = await api.post<{ id: number; customer?: Customer }>(
          "/customers",
          body
        );
        await onSaved(
          created.customer ?? {
            id: created.id,
            name: body.name,
            phone: body.phone ?? null,
            address: body.address ?? null,
            credit_limit_paise: body.creditLimitPaise,
            created_at: new Date().toISOString(),
          }
        );
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not save customer";
      setError(message);
      notifyError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={value ? "Edit customer" : "New customer"}>
      <div className="space-y-3">
        <Field label="Name" required error={errors.name}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <div className={showCredit ? "grid grid-cols-2 gap-2" : ""}>
          <Field label="Phone" error={errors.phone} hint={showCredit ? undefined : "required for online orders"}>
            <Input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              inputMode="tel"
            />
          </Field>
          {showCredit ? (
            <Field label="Credit limit (₹)">
              <Input
                inputMode="decimal"
                value={credit}
                onChange={(event) => setCredit(event.target.value)}
              />
            </Field>
          ) : null}
        </div>
        <Field label="Address" hint={showCredit ? undefined : "optional"}>
          <Textarea value={address} onChange={(event) => setAddress(event.target.value)} />
        </Field>
        <ErrorBanner message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy} disabled={!name.trim()}>
            Save customer
          </Button>
        </div>
      </div>
    </Modal>
  );
}
