import { useMemo, useState } from "react";
import { ArchiveRestore, Pencil, Plus, RefreshCw, Search, Trash2 } from "lucide-react";
import { api } from "../api";
import { invalidateCatalogue, useCatalogue, useFetch } from "../hooks";
import { formatPaise } from "../../shared/money";
import { formatQty } from "../../shared/units";
import type { Customer, Doctor, Product, Supplier, TaxRate } from "../types";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  Field,
  Input,
  Modal,
  PageHeader,
  Select,
  Spinner,
  TableWrap,
  Td,
  Textarea,
  Th,
} from "../components/ui";
import { scheduleLabel } from "../lib/stock";
import { numberFromInput } from "../lib/format";
import { SupplierForm } from "../components/SupplierForm";
import { CustomerForm } from "../components/CustomerForm";
import { ConfirmDialog, type ConfirmationInput } from "../components/ConfirmDialog";
import { notifyError } from "../components/Toast";
import { useFieldErrors } from "../lib/formErrors";

/** Preset medicine types. They are stored in the same lower-case form the rest
 * of the app already uses ("tablet"), and the bill capitalises them. */
const UNIT_LABEL_OPTIONS = [
  "tablet",
  "capsule",
  "injection",
  "syrup",
  "bottle",
  "ointment",
  "drops",
  "packet",
  "sachet",
] as const;

const OTHER_UNIT_LABEL = "other";

function unitLabelName(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

type Tab = "products" | "suppliers" | "customers" | "doctors" | "archived";

type ArchivedMasters = {
  products: Array<{
    id: number;
    name: string;
    generic_name: string | null;
    manufacturer: string | null;
    pack_size: number;
    unit_label: string;
  }>;
  suppliers: Supplier[];
  customers: Customer[];
  doctors: Doctor[];
};

export function MastersPage() {
  const { catalogue, loading, error, reload } = useCatalogue();
  const archived = useFetch<ArchivedMasters>("/masters/archived");
  const [notice, setNotice] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<{
    kind: "product" | "supplier" | "customer" | "doctor";
    id: number;
    name: string;
  } | null>(null);
  const [pendingBarcode] = useState(() => {
    const pending = sessionStorage.getItem("medistore.pendingBarcode");
    if (pending) sessionStorage.removeItem("medistore.pendingBarcode");
    return pending ?? "";
  });
  const [tab, setTab] = useState<Tab>("products");
  const [query, setQuery] = useState("");
  const [productModal, setProductModal] = useState<Product | "new" | null>(
    pendingBarcode ? "new" : null
  );
  const [initialBarcode, setInitialBarcode] = useState(pendingBarcode);
  const [supplierModal, setSupplierModal] = useState<Supplier | "new" | null>(null);
  const [customerModal, setCustomerModal] = useState<Customer | "new" | null>(null);
  const [doctorModal, setDoctorModal] = useState<Doctor | "new" | null>(null);

  const products = useMemo(() => {
    const list = catalogue?.products ?? [];
    const term = query.trim().toLowerCase();
    if (!term) return list;
    return list.filter(
      (product) =>
        product.name.toLowerCase().includes(term) ||
        (product.generic_name ?? "").toLowerCase().includes(term) ||
        (product.barcodes ?? []).some((barcode) => barcode.includes(term))
    );
  }, [catalogue, query]);

  async function afterChange() {
    invalidateCatalogue();
    await reload(true);
    archived.reload();
  }

  function removeMaster(kind: "product" | "supplier" | "customer" | "doctor", id: number, name: string) {
    setNotice(null);
    setPendingDelete({ kind, id, name });
  }

  async function confirmRemove({ secret, reason }: ConfirmationInput) {
    if (!pendingDelete) return;
    const { kind, id, name } = pendingDelete;
    const result = await api.delete<{ action: "delete" | "archive" }>(
      `/masters/${kind}/${id}`,
      { secret, reason }
    );
    setNotice(
      result.action === "delete"
        ? `${name} was removed.`
        : `${name} was archived. Its history is unchanged.`
    );
    setPendingDelete(null);
    await afterChange();
  }

  async function restoreMaster(
    kind: "product" | "supplier" | "customer" | "doctor",
    id: number,
    name: string
  ) {
    try {
      await api.post(`/masters/${kind}/${id}/restore`);
      setNotice(`${name} was restored.`);
      await afterChange();
    } catch (caught) {
      notifyError(caught instanceof Error ? caught.message : "Could not restore the record");
    }
  }

  const archivedCount =
    (archived.data?.products.length ?? 0) +
    (archived.data?.suppliers.length ?? 0) +
    (archived.data?.customers.length ?? 0) +
    (archived.data?.doctors.length ?? 0);

  const counts = {
    products: catalogue?.products.length ?? 0,
    suppliers: catalogue?.suppliers.length ?? 0,
    customers: catalogue?.customers.length ?? 0,
    doctors: catalogue?.doctors.length ?? 0,
    archived: archivedCount,
  };

  return (
    <div>
      <PageHeader
        title="Catalogue"
        subtitle="Medicines, barcodes, suppliers, customers and doctors."
        actions={
          <Button variant="secondary" size="sm" onClick={() => void afterChange()}>
            <RefreshCw className="h-4 w-4" /> Refresh
          </Button>
        }
      />

      <ErrorBanner message={error ?? archived.error} />
      {notice ? (
        <div className="mb-4 rounded-xl border border-ok/20 bg-ok-soft px-3 py-2 text-sm text-ok">
          {notice}
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-1">
        {(
          [
            ["products", "Medicines", counts.products],
            ["suppliers", "Suppliers", counts.suppliers],
            ["customers", "Customers", counts.customers],
            ["doctors", "Doctors", counts.doctors],
            ["archived", "Archived", counts.archived],
          ] as Array<[Tab, string, number]>
        ).map(([value, label, count]) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`rounded-[9px] px-3 py-1.5 text-xs font-medium ${
              tab === value ? "bg-accent text-white" : "text-muted hover:bg-paper"
            }`}
          >
            {label} <span className="opacity-70">({count})</span>
          </button>
        ))}
      </div>

      {loading && !catalogue ? (
        <Spinner label="Loading catalogue" />
      ) : (
        <>
          {tab === "products" ? (
            <div className="space-y-3">
              <Card className="flex flex-wrap items-center gap-2 p-3">
                <div className="relative min-w-[220px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                  <Input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search medicine, generic name or barcode…"
                    className="pl-9"
                  />
                </div>
                <Button onClick={() => { setInitialBarcode(""); setProductModal("new"); }}>
                  <Plus className="h-4 w-4" /> Add medicine
                </Button>
              </Card>

              <TableWrap>
                <thead>
                  <tr>
                    <Th>Medicine</Th>
                    <Th>Pack</Th>
                    <Th>Schedule</Th>
                    <Th>GST</Th>
                    <Th className="text-right">Sellable</Th>
                    <Th className="text-right">Reorder</Th>
                    <Th>Barcodes</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {products.map((product) => (
                    <tr key={product.id} className="hover:bg-paper/60">
                      <Td>
                        <p className="font-medium">{product.name}</p>
                        <p className="text-[11px] text-muted">
                          {product.generic_name ?? "—"}
                          {product.manufacturer ? ` · ${product.manufacturer}` : ""}
                        </p>
                      </Td>
                      <Td className="text-muted">
                        {product.pack_size} {product.unit_label}/pack
                      </Td>
                      <Td>
                        {product.schedule === "NONE" ? (
                          <span className="text-muted">—</span>
                        ) : (
                          <Badge tone="warn">{scheduleLabel(product.schedule)}</Badge>
                        )}
                      </Td>
                      <Td className="num">{(product.rate_bps / 100).toFixed(0)}%</Td>
                      <Td className="num text-right">
                        <Badge tone={product.sellable_base > 0 ? "ok" : "danger"}>
                          {product.sellable_base}
                        </Badge>
                      </Td>
                      <Td className="num text-right">{product.reorder_level_base}</Td>
                      <Td className="text-[11px] text-muted">
                        {product.barcodes?.length ? product.barcodes.join(", ") : "—"}
                      </Td>
                      <Td className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setInitialBarcode("");
                              setProductModal(product);
                            }}
                            aria-label={`Edit ${product.name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void removeMaster("product", product.id, product.name)}
                            aria-label={`Remove ${product.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-danger" />
                          </Button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
              {products.length === 0 ? (
                <Card className="p-6 text-center text-sm text-muted">
                  No medicines match. Add one to start billing.
                </Card>
              ) : null}
            </div>
          ) : null}

          {tab === "suppliers" ? (
            <div className="space-y-3">
              <div className="flex justify-end">
                <Button onClick={() => setSupplierModal("new")}>
                  <Plus className="h-4 w-4" /> Add supplier
                </Button>
              </div>
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Supplier</Th>
                    <Th>Phone</Th>
                    <Th>GSTIN</Th>
                    <Th>Address</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {catalogue?.suppliers.map((supplier) => (
                    <tr key={supplier.id} className="hover:bg-paper/60">
                      <Td className="font-medium">{supplier.name}</Td>
                      <Td className="text-muted">{supplier.phone ?? "—"}</Td>
                      <Td className="text-muted">{supplier.gstin ?? "—"}</Td>
                      <Td className="text-muted">{supplier.address ?? "—"}</Td>
                      <Td className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setSupplierModal(supplier)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void removeMaster("supplier", supplier.id, supplier.name)}
                            aria-label={`Remove ${supplier.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-danger" />
                          </Button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </div>
          ) : null}

          {tab === "customers" ? (
            <div className="space-y-3">
              <div className="flex justify-end">
                <Button onClick={() => setCustomerModal("new")}>
                  <Plus className="h-4 w-4" /> Add customer
                </Button>
              </div>
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Customer</Th>
                    <Th>Phone</Th>
                    <Th>Address</Th>
                    <Th className="text-right">Credit limit</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {catalogue?.customers.map((customer) => (
                    <tr key={customer.id} className="hover:bg-paper/60">
                      <Td className="font-medium">{customer.name}</Td>
                      <Td className="text-muted">{customer.phone ?? "—"}</Td>
                      <Td className="text-muted">{customer.address ?? "—"}</Td>
                      <Td className="num text-right">
                        {formatPaise(customer.credit_limit_paise)}
                      </Td>
                      <Td className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setCustomerModal(customer)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void removeMaster("customer", customer.id, customer.name)}
                            aria-label={`Remove ${customer.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-danger" />
                          </Button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </div>
          ) : null}

          {tab === "archived" ? (
            <div className="space-y-3">
              {archived.loading && !archived.data ? (
                <Spinner label="Loading archived records" />
              ) : archivedCount === 0 ? (
                <Card className="p-6 text-center text-sm text-muted">
                  Nothing is archived. Records that appear in history appear here when removed.
                </Card>
              ) : (
                <>
                  <ArchivedSection
                    title="Medicines"
                    rows={(archived.data?.products ?? []).map((product) => ({
                      id: product.id,
                      label: product.name,
                      detail: `${product.pack_size} ${product.unit_label}/pack${product.generic_name ? ` · ${product.generic_name}` : ""}`,
                    }))}
                    onRestore={(id, name) => void restoreMaster("product", id, name)}
                  />
                  <ArchivedSection
                    title="Suppliers"
                    rows={(archived.data?.suppliers ?? []).map((supplier) => ({
                      id: supplier.id,
                      label: supplier.name,
                      detail: supplier.phone ?? supplier.gstin ?? "No contact details",
                    }))}
                    onRestore={(id, name) => void restoreMaster("supplier", id, name)}
                  />
                  <ArchivedSection
                    title="Customers"
                    rows={(archived.data?.customers ?? []).map((customer) => ({
                      id: customer.id,
                      label: customer.name,
                      detail: customer.phone ?? customer.address ?? "No contact details",
                    }))}
                    onRestore={(id, name) => void restoreMaster("customer", id, name)}
                  />
                  <ArchivedSection
                    title="Doctors"
                    rows={(archived.data?.doctors ?? []).map((doctor) => ({
                      id: doctor.id,
                      label: doctor.name,
                      detail: doctor.registration_no ?? "No registration number",
                    }))}
                    onRestore={(id, name) => void restoreMaster("doctor", id, name)}
                  />
                </>
              )}
            </div>
          ) : null}

          {tab === "doctors" ? (
            <div className="space-y-3">
              <div className="flex justify-end">
                <Button onClick={() => setDoctorModal("new")}>
                  <Plus className="h-4 w-4" /> Add doctor
                </Button>
              </div>
              <TableWrap>
                <thead>
                  <tr>
                    <Th>Doctor</Th>
                    <Th>Registration no.</Th>
                    <Th>Phone</Th>
                    <Th />
                  </tr>
                </thead>
                <tbody>
                  {catalogue?.doctors.map((doctor) => (
                    <tr key={doctor.id} className="hover:bg-paper/60">
                      <Td className="font-medium">{doctor.name}</Td>
                      <Td className="text-muted">{doctor.registration_no ?? "—"}</Td>
                      <Td className="text-muted">{doctor.phone ?? "—"}</Td>
                      <Td className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button variant="ghost" size="sm" onClick={() => setDoctorModal(doctor)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void removeMaster("doctor", doctor.id, doctor.name)}
                            aria-label={`Remove ${doctor.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-danger" />
                          </Button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
            </div>
          ) : null}
        </>
      )}

      <ProductForm
        key={productModal === "new" ? `new-${initialBarcode}` : `product-${productModal?.id ?? "none"}`}
        open={productModal !== null}
        product={productModal === "new" ? null : productModal}
        initialBarcode={initialBarcode}
        taxRates={catalogue?.taxRates ?? []}
        onClose={() => { setProductModal(null); setInitialBarcode(""); }}
        onSaved={async () => {
          setProductModal(null);
          setInitialBarcode("");
          await afterChange();
        }}
      />

      <SupplierForm
        key={supplierModal === "new" ? "new-supplier" : `supplier-${supplierModal?.id ?? "none"}`}
        open={supplierModal !== null}
        value={supplierModal === "new" ? null : supplierModal}
        onClose={() => setSupplierModal(null)}
        onSaved={async () => { setSupplierModal(null); await afterChange(); }}
      />
      <CustomerForm
        key={customerModal === "new" ? "new-customer" : `customer-${customerModal?.id ?? "none"}`}
        open={customerModal !== null}
        value={customerModal === "new" ? null : customerModal}
        onClose={() => setCustomerModal(null)}
        onSaved={async () => { setCustomerModal(null); await afterChange(); }}
      />
      <DoctorForm
        key={doctorModal === "new" ? "new-doctor" : `doctor-${doctorModal?.id ?? "none"}`}
        open={doctorModal !== null}
        value={doctorModal === "new" ? null : doctorModal}
        onClose={() => setDoctorModal(null)}
        onSaved={async () => { setDoctorModal(null); await afterChange(); }}
      />

      <ConfirmDialog
        key={pendingDelete ? `${pendingDelete.kind}-${pendingDelete.id}` : "closed"}
        open={pendingDelete !== null}
        title={pendingDelete ? `Remove ${pendingDelete.name}?` : "Remove record"}
        description="Unused records are deleted. Records that appear in bills or purchases are archived instead, and a medicine with stock on hand cannot be removed."
        confirmLabel="Remove"
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmRemove}
      />
    </div>
  );
}

function ArchivedSection({
  title,
  rows,
  onRestore,
}: {
  title: string;
  rows: Array<{ id: number; label: string; detail: string }>;
  onRestore: (id: number, name: string) => void;
}) {
  if (rows.length === 0) return null;
  return (
    <Card className="overflow-hidden">
      <p className="border-b border-line px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted">
        {title} ({rows.length})
      </p>
      <ul className="divide-y divide-line">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{row.label}</p>
              <p className="truncate text-[11px] text-muted">{row.detail}</p>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => onRestore(row.id, row.label)}
            >
              <ArchiveRestore className="h-4 w-4" /> Restore
            </Button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ProductForm({
  open,
  product,
  initialBarcode,
  taxRates,
  onClose,
  onSaved,
}: {
  open: boolean;
  product: Product | null;
  initialBarcode: string;
  taxRates: TaxRate[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(product?.name ?? "");
  const [genericName, setGenericName] = useState(product?.generic_name ?? "");
  const [manufacturer, setManufacturer] = useState(product?.manufacturer ?? "");
  const [packSize, setPackSize] = useState(String(product?.pack_size ?? 10));
  const savedLabel = (product?.unit_label ?? "").trim();
  const savedPreset = UNIT_LABEL_OPTIONS.find(
    (option) => option === savedLabel.toLowerCase()
  );
  const [unitChoice, setUnitChoice] = useState(
    savedPreset ?? (savedLabel ? OTHER_UNIT_LABEL : "tablet")
  );
  const [customUnit, setCustomUnit] = useState(
    savedPreset || !savedLabel ? "" : savedLabel
  );
  const [schedule, setSchedule] = useState(product?.schedule ?? "NONE");
  const [taxRateId, setTaxRateId] = useState<number | "">(product?.tax_rate_id ?? "");
  const [hsnCode, setHsnCode] = useState(product?.hsn_code ?? "");
  const [reorder, setReorder] = useState(String(product?.reorder_level_base ?? 0));
  const [barcodes, setBarcodes] = useState(
    (product?.barcodes ?? []).join("\n") || initialBarcode
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { errors, show } = useFieldErrors();

  const defaultTax = taxRates.find((rate) => rate.is_default === 1)?.id ?? "";

  const unitLabel =
    unitChoice === OTHER_UNIT_LABEL ? customUnit.trim() : unitChoice;

  async function save() {
    if (!show(name.trim() ? {} : { name: "Enter the medicine name." })) return;
    if (!unitLabel) {
      setError("Type a unit label, or pick one of the presets.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const body = {
        name,
        genericName: genericName || undefined,
        manufacturer: manufacturer || undefined,
        packSize: Math.max(1, Math.trunc(numberFromInput(packSize, 1))),
        unitLabel,
        schedule,
        taxRateId: taxRateId === "" ? (defaultTax || null) : Number(taxRateId),
        hsnCode: hsnCode || undefined,
        reorderLevelBase: Math.max(0, Math.trunc(numberFromInput(reorder, 0))),
        barcodes: barcodes
          .split(/[\n,]+/)
          .map((code) => code.trim())
          .filter(Boolean),
      };
      if (product) {
        await api.patch(`/products/${product.id}`, body);
      } else {
        await api.post("/products", body);
      }
      await onSaved();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not save medicine";
      setError(message);
      notifyError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={product ? "Edit medicine" : "Add medicine"} wide>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Medicine name" required error={errors.name}>
            <Input value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Generic name">
            <Input value={genericName} onChange={(event) => setGenericName(event.target.value)} />
          </Field>
          <Field label="Manufacturer">
            <Input value={manufacturer} onChange={(event) => setManufacturer(event.target.value)} />
          </Field>
          <Field label="HSN code">
            <Input value={hsnCode} onChange={(event) => setHsnCode(event.target.value)} />
          </Field>
          <Field label="Pack size" hint="base units per pack">
            <Input
              inputMode="numeric"
              value={packSize}
              onChange={(event) => setPackSize(event.target.value)}
            />
          </Field>
          <Field label="Unit label" hint="shown on the bill">
            <Select
              value={unitChoice}
              onChange={(event) => setUnitChoice(event.target.value)}
            >
              {UNIT_LABEL_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {unitLabelName(option)}
                </option>
              ))}
              <option value={OTHER_UNIT_LABEL}>Other</option>
            </Select>
          </Field>
          {unitChoice === OTHER_UNIT_LABEL ? (
            <Field label="Custom unit label" hint="as it should appear">
              <Input
                value={customUnit}
                onChange={(event) => setCustomUnit(event.target.value)}
                placeholder="Type the label"
              />
            </Field>
          ) : null}
          <Field label="Schedule">
            <Select value={schedule} onChange={(event) => setSchedule(event.target.value)}>
              <option value="NONE">None</option>
              <option value="H">Schedule H</option>
              <option value="H1">Schedule H1</option>
              <option value="X">Schedule X</option>
            </Select>
          </Field>
          <Field label="GST rate">
            <Select
              value={taxRateId}
              onChange={(event) =>
                setTaxRateId(event.target.value ? Number(event.target.value) : "")
              }
            >
              <option value="">Default</option>
              {taxRates.map((rate) => (
                <option key={rate.id} value={rate.id}>
                  {rate.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Reorder level"
            hint={`base units · equals ${formatQty(
              Math.max(0, Math.trunc(numberFromInput(reorder, 0))),
              Math.max(1, Math.trunc(numberFromInput(packSize, 1))),
              unitLabel.trim() || "unit"
            )}`}
          >
            <Input
              inputMode="numeric"
              value={reorder}
              onChange={(event) => setReorder(event.target.value)}
            />
          </Field>
        </div>
        <Field label="Barcodes" hint="one per line or comma separated">
          <Textarea
            value={barcodes}
            onChange={(event) => setBarcodes(event.target.value)}
            placeholder="8901234567890"
          />
        </Field>
        <ErrorBanner message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={busy} disabled={!name.trim()}>
            {product ? "Save changes" : "Add medicine"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function DoctorForm({
  open,
  value,
  onClose,
  onSaved,
}: {
  open: boolean;
  value: Doctor | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [name, setName] = useState(value?.name ?? "");
  const [registrationNo, setRegistrationNo] = useState(value?.registration_no ?? "");
  const [phone, setPhone] = useState(value?.phone ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { errors, show } = useFieldErrors();

  async function save() {
    if (!show(name.trim() ? {} : { name: "Enter the doctor name." })) return;
    setBusy(true);
    setError(null);
    try {
      const body = {
        name,
        registrationNo: registrationNo || undefined,
        phone: phone || undefined,
      };
      if (value) await api.patch(`/doctors/${value.id}`, body);
      else await api.post("/doctors", body);
      await onSaved();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not save doctor";
      setError(message);
      notifyError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title={value ? "Edit doctor" : "Add doctor"}>
      <div className="space-y-3">
        <Field label="Name" required error={errors.name}>
          <Input value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Registration no.">
            <Input value={registrationNo} onChange={(event) => setRegistrationNo(event.target.value)} />
          </Field>
          <Field label="Phone">
            <Input value={phone} onChange={(event) => setPhone(event.target.value)} />
          </Field>
        </div>
        <ErrorBanner message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button onClick={() => void save()} loading={busy} disabled={!name.trim()}>Save</Button>
        </div>
      </div>
    </Modal>
  );
}
