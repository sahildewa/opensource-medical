import { useMemo, useRef, useState } from "react";
import {
  Camera,
  PackagePlus,
  Plus,
  ScanLine,
  Trash2,
} from "lucide-react";
import { ApiError, api } from "../api";
import { invalidateCatalogue, useCatalogue, useFetch } from "../hooks";
import { formatPaise, paiseFromRupees } from "../../shared/money";
import { formatQty, packAndLooseToBase } from "../../shared/units";
import type {
  BarcodeLookup,
  Product,
  PurchaseListItem,
  TaxRate,
} from "../types";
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
  Select,
  Spinner,
  TableWrap,
  Td,
  Th,
} from "../components/ui";
import { CameraScanner } from "../components/CameraScanner";
import { SupplierForm } from "../components/SupplierForm";
import { notifyError } from "../components/Toast";
import { useFieldErrors, type FieldErrors } from "../lib/formErrors";
import { formatDate, monthInput, numberFromInput, todayInput } from "../lib/format";

type DraftLine = {
  key: string;
  productId: number | "";
  batchNo: string;
  expiry: string;
  packs: string;
  loose: string;
  free: string;
  mrp: string;
  rate: string;
};

function newLine(): DraftLine {
  return {
    key: crypto.randomUUID(),
    productId: "",
    batchNo: "",
    expiry: monthInput(12),
    packs: "1",
    loose: "0",
    free: "0",
    mrp: "",
    rate: "",
  };
}

export function PurchasesPage({ navigate }: { navigate: (route: string) => void }) {
  const {
    catalogue,
    loading: catalogueLoading,
    error: catalogueError,
    reload: reloadCatalogue,
  } = useCatalogue();
  const purchases = useFetch<{ purchases: PurchaseListItem[] }>("/purchases");

  const [showForm, setShowForm] = useState(false);
  const [supplierId, setSupplierId] = useState<number | "">("");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(todayInput());
  const [lines, setLines] = useState<DraftLine[]>([newLine()]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [supplierOpen, setSupplierOpen] = useState(false);
  const { errors, setErrors, show, clear } = useFieldErrors();
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState("");
  const [scanBusy, setScanBusy] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [quickBarcode, setQuickBarcode] = useState<string | null>(null);
  const key = useRef(crypto.randomUUID());

  const productMap = useMemo(
    () => new Map((catalogue?.products ?? []).map((product) => [product.id, product])),
    [catalogue]
  );
  const taxRates: TaxRate[] = catalogue?.taxRates ?? [];
  const suppliers = catalogue?.suppliers ?? [];

  function lineQty(line: DraftLine): number {
    const product = productMap.get(Number(line.productId));
    if (!product) return 0;
    const packs = Math.max(0, Math.trunc(numberFromInput(line.packs)));
    const loose = Math.max(0, Math.trunc(numberFromInput(line.loose)));
    try {
      return packAndLooseToBase(packs, loose, product.pack_size);
    } catch {
      return packs * product.pack_size;
    }
  }

  function lineTotal(line: DraftLine): number {
    const product = productMap.get(Number(line.productId));
    if (!product) return 0;
    const qty = lineQty(line);
    const rate = Math.max(0, paiseFromRupees(numberFromInput(line.rate)));
    return Math.round((rate * qty) / product.pack_size);
  }

  const draftTotal = lines.reduce((sum, line) => sum + lineTotal(line), 0);

  function updateLine(keyToChange: string, patch: Partial<DraftLine>) {
    setLines((current) =>
      current.map((line) => (line.key === keyToChange ? { ...line, ...patch } : line))
    );
    setErrors((current) => {
      const prefix = `line:${keyToChange}:`;
      const stale = Object.keys(current).filter((name) => name.startsWith(prefix));
      if (stale.length === 0) return current;
      const next = { ...current };
      for (const name of stale) delete next[name];
      return next;
    });
  }

  function openForm() {
    setShowForm(true);
    setError(null);
    setNotice(null);
    clear();
    setSupplierId(suppliers[0]?.id ?? "");
    setInvoiceNo("");
    setInvoiceDate(todayInput());
    setLines([newLine()]);
  }

  function handleScanned(raw: string) {
    const code = raw.trim();
    if (!code) return;
    setScan("");
    setScanBusy(true);
    setError(null);
    void (async () => {
      try {
        const lookup = await api.get<BarcodeLookup>(`/barcode/${encodeURIComponent(code)}`);
        const gs1 = lookup.gs1;
        setLines((current) => [
          ...current,
          {
            ...newLine(),
            productId: lookup.product.id,
            batchNo: gs1?.batchNo ?? "",
            expiry: gs1?.expiry ? gs1.expiry.slice(0, 7) : monthInput(12),
            packs: gs1?.qty ? String(gs1.qty) : "1",
          },
        ]);
        setNotice(`${lookup.product.name} added from barcode.`);
      } catch (caught) {
        if (caught instanceof ApiError && caught.status === 404) {
          setQuickBarcode(code);
        } else {
          setError(caught instanceof Error ? caught.message : "Could not read barcode");
        }
      } finally {
        setScanBusy(false);
      }
    })();
  }

  async function submit() {
    setError(null);
    setNotice(null);
    const found: FieldErrors = {};
    if (!supplierId) {
      found.supplier = suppliers.length === 0 ? "Add a supplier first." : "Choose a supplier.";
    }
    lines.forEach((line, index) => {
      const prefix = `line:${line.key}:`;
      const product = productMap.get(Number(line.productId));
      if (!product) {
        found[`${prefix}product`] = `Choose a medicine on line ${index + 1}.`;
        return;
      }
      if (!line.batchNo.trim()) found[`${prefix}batch`] = "Enter the batch number.";
      if (!line.expiry) found[`${prefix}expiry`] = "Enter the expiry month.";
      const packs = Math.max(0, Math.trunc(numberFromInput(line.packs)));
      const loose = Math.max(0, Math.trunc(numberFromInput(line.loose)));
      if (loose >= product.pack_size && product.pack_size > 1) {
        found[`${prefix}loose`] = `Fewer than ${product.pack_size} (one pack).`;
      } else if (packs * product.pack_size + loose <= 0) {
        found[`${prefix}packs`] = "More than zero.";
      }
    });
    if (!show(found)) return;

    const items: Array<Record<string, number | string>> = [];
    try {
      for (const line of lines) {
        const product = productMap.get(Number(line.productId));
        if (!product) continue;
        const packs = Math.max(0, Math.trunc(numberFromInput(line.packs)));
        const loose = Math.max(0, Math.trunc(numberFromInput(line.loose)));
        const qtyBase = packAndLooseToBase(packs, loose, product.pack_size);
        const freeQtyBase = Math.max(0, Math.trunc(numberFromInput(line.free)));
        items.push({
          productId: product.id,
          batchNo: line.batchNo.trim(),
          expiry: line.expiry,
          qtyBase,
          freeQtyBase,
          mrpPaisePerPack: paiseFromRupees(numberFromInput(line.mrp)),
          purchaseRatePaisePerPack: paiseFromRupees(numberFromInput(line.rate)),
        });
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Check the amounts";
      setError(message);
      notifyError(message);
      return;
    }

    setBusy(true);
    try {
      await api.post(
        "/purchases",
        { supplierId, invoiceNo: invoiceNo || undefined, invoiceDate, items },
        { "idempotency-key": key.current }
      );
      key.current = crypto.randomUUID();
      invalidateCatalogue();
      await reloadCatalogue(true);
      purchases.reload();
      setShowForm(false);
      setNotice("Purchase posted. Batches and the stock ledger were updated atomically.");
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not post the purchase";
      setError(message);
      notifyError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Purchases"
        subtitle="Receive stock into batches. The same medicine with a different batch or expiry becomes a new row."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setCameraOpen(true)}>
              <Camera className="h-4 w-4" /> Scan
            </Button>
            <Button size="sm" onClick={openForm}>
              <PackagePlus className="h-4 w-4" /> New purchase
            </Button>
          </>
        }
      />

      <ErrorBanner message={catalogueError ?? purchases.error} />
      {notice ? (
        <div className="mb-4 rounded-xl border border-ok/20 bg-ok-soft px-3 py-2 text-sm text-ok">
          {notice}
        </div>
      ) : null}

      <Card>
        {purchases.loading && !purchases.data ? (
          <Spinner label="Loading purchases" />
        ) : (purchases.data?.purchases.length ?? 0) === 0 ? (
          <EmptyState
            title="No purchases yet"
            description="Post a supplier bill to create the first batches."
            action={<Button onClick={openForm}>New purchase</Button>}
          />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Date</Th>
                <Th>Supplier</Th>
                <Th>Invoice</Th>
                <Th className="text-right">Lines</Th>
                <Th className="text-right">Total</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {purchases.data?.purchases.map((purchase) => (
                <tr key={purchase.id} className="hover:bg-paper/60">
                  <Td>{formatDate(purchase.created_at.slice(0, 10))}</Td>
                  <Td className="font-medium">{purchase.supplier_name}</Td>
                  <Td className="text-muted">
                    {purchase.invoice_no ?? "—"}
                    <br />
                    <span className="text-[10px]">{formatDate(purchase.invoice_date)}</span>
                  </Td>
                  <Td className="num text-right">{purchase.item_count}</Td>
                  <Td className="num text-right font-medium">
                    {formatPaise(purchase.total_paise)}
                  </Td>
                  <Td>
                    <Badge tone={purchase.status === "posted" ? "ok" : "danger"}>
                      {purchase.status}
                    </Badge>
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>

      <Modal open={showForm} onClose={() => setShowForm(false)} title="New purchase" wide>
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="sm:col-span-2">
              <div className="flex items-end gap-2">
                <Field
                  label="Supplier"
                  required
                  error={errors.supplier}
                  className="min-w-0 flex-1"
                >
                  <Select
                    value={supplierId}
                    onChange={(event) => {
                      setSupplierId(event.target.value ? Number(event.target.value) : "");
                      setErrors((current) => {
                        if (!current.supplier) return current;
                        const next = { ...current };
                        delete next.supplier;
                        return next;
                      });
                    }}
                  >
                    <option value="">Choose supplier</option>
                    {suppliers.map((supplier) => (
                      <option key={supplier.id} value={supplier.id}>
                        {supplier.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button
                  type="button"
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => setSupplierOpen(true)}
                >
                  <Plus className="h-4 w-4" /> New supplier
                </Button>
              </div>
              {suppliers.length === 0 ? (
                <p className="mt-1 text-[11px] font-medium text-danger">
                  Add a supplier first.
                </p>
              ) : null}
            </div>
            <Field label="Supplier invoice no.">
              <Input
                value={invoiceNo}
                onChange={(event) => setInvoiceNo(event.target.value)}
                placeholder="e.g. SD/1234"
              />
            </Field>
            <Field label="Invoice date">
              <Input
                type="date"
                value={invoiceDate}
                onChange={(event) => setInvoiceDate(event.target.value)}
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-paper p-2">
            <ScanLine className="h-4 w-4 text-muted" />
            <Input
              value={scan}
              onChange={(event) => setScan(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  handleScanned(scan);
                }
              }}
              placeholder="Scan barcode to add a line (GS1 fills batch/expiry/qty)"
              className="h-9 min-w-[220px] flex-1 border-0 bg-transparent focus:ring-0"
              aria-label="Scan barcode for purchase"
            />
            {scanBusy ? <span className="text-xs text-muted">Reading…</span> : null}
            <Button variant="secondary" size="sm" onClick={() => setCameraOpen(true)}>
              <Camera className="h-4 w-4" /> Camera
            </Button>
          </div>

          {catalogueLoading && !catalogue ? <Spinner label="Loading medicines" /> : null}

          <div className="space-y-3">
            {lines.map((line, index) => {
              const product = productMap.get(Number(line.productId));
              const qty = lineQty(line);
              return (
                <div key={line.key} className="rounded-xl border border-line p-3">
                  <div className="grid gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-4">
                      <Field
                        label={`Medicine ${index + 1}`}
                        required
                        error={errors[`line:${line.key}:product`]}
                      >
                        <Select
                          value={line.productId}
                          onChange={(event) =>
                            updateLine(line.key, {
                              productId: event.target.value ? Number(event.target.value) : "",
                            })
                          }
                        >
                          <option value="">Choose medicine</option>
                          {catalogue?.products.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name} · {item.pack_size} {item.unit_label}/pack
                            </option>
                          ))}
                        </Select>
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field
                        label="Batch no."
                        required
                        error={errors[`line:${line.key}:batch`]}
                      >
                        <Input
                          value={line.batchNo}
                          onChange={(event) => updateLine(line.key, { batchNo: event.target.value })}
                          placeholder="B-123"
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field
                        label="Expiry month"
                        required
                        error={errors[`line:${line.key}:expiry`]}
                      >
                        <Input
                          type="month"
                          value={line.expiry}
                          onChange={(event) => updateLine(line.key, { expiry: event.target.value })}
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-1">
                      <Field label="Packs" error={errors[`line:${line.key}:packs`]}>
                        <Input
                          inputMode="numeric"
                          value={line.packs}
                          onChange={(event) => updateLine(line.key, { packs: event.target.value })}
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-1">
                      <Field label="Loose" error={errors[`line:${line.key}:loose`]}>
                        <Input
                          inputMode="numeric"
                          value={line.loose}
                          onChange={(event) => updateLine(line.key, { loose: event.target.value })}
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-1">
                      <Field label="Free">
                        <Input
                          inputMode="numeric"
                          value={line.free}
                          onChange={(event) => updateLine(line.key, { free: event.target.value })}
                          title="Free base units added to stock"
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-1 flex items-end justify-end">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          setLines((current) =>
                            current.length === 1
                              ? [newLine()]
                              : current.filter((entry) => entry.key !== line.key)
                          )
                        }
                        aria-label="Remove line"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>

                  <div className="mt-2 grid gap-2 sm:grid-cols-12">
                    <div className="sm:col-span-2">
                      <Field label="MRP / pack (₹)" required>
                        <Input
                          inputMode="decimal"
                          value={line.mrp}
                          onChange={(event) => updateLine(line.key, { mrp: event.target.value })}
                          placeholder="0.00"
                        />
                      </Field>
                    </div>
                    <div className="sm:col-span-2">
                      <Field label="Purchase rate / pack (₹)">
                        <Input
                          inputMode="decimal"
                          value={line.rate}
                          onChange={(event) => updateLine(line.key, { rate: event.target.value })}
                          placeholder="0.00"
                        />
                      </Field>
                    </div>
                    <div className="flex items-end sm:col-span-8">
                      <p className="text-xs text-muted">
                        {product
                          ? `${formatQty(qty, product.pack_size, product.unit_label)} · line total ${formatPaise(lineTotal(line))}`
                          : "Choose a medicine to see the line total."}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <ErrorBanner message={error} />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setLines((current) => [...current, newLine()])}
            >
              <Plus className="h-4 w-4" /> Add line
            </Button>
            <div className="flex items-center gap-3">
              <p className="text-sm text-muted">
                Total <span className="num font-semibold text-ink">{formatPaise(draftTotal)}</span>
              </p>
              <Button onClick={() => void submit()} loading={busy}>
                Post purchase
              </Button>
            </div>
          </div>
        </div>
      </Modal>

      <SupplierForm
        open={supplierOpen}
        value={null}
        onClose={() => setSupplierOpen(false)}
        onSaved={async (supplier) => {
          setSupplierOpen(false);
          await reloadCatalogue(true);
          setSupplierId(supplier.id);
          setErrors((current) => {
            if (!current.supplier) return current;
            const next = { ...current };
            delete next.supplier;
            return next;
          });
          setNotice(`${supplier.name} added and selected.`);
        }}
      />

      <QuickCreateProduct
        barcode={quickBarcode}
        taxRates={taxRates}
        onClose={() => setQuickBarcode(null)}
        onCreated={async (product) => {
          await reloadCatalogue(true);
          setLines((current) => [
            ...current,
            {
              ...newLine(),
              productId: product.id,
              batchNo: "",
              expiry: monthInput(12),
              packs: "1",
            },
          ]);
          setQuickBarcode(null);
          setNotice(`${product.name} created and added to the purchase.`);
        }}
      />

      <CameraScanner
        key={cameraOpen ? "camera-open" : "camera-closed"}
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onScan={handleScanned}
      />

      <p className="mt-4 text-[11px] text-muted">
        Stock is added in one transaction. Receiving an already-expired batch is rejected by the
        server. Need a supplier?{" "}
        <button
          type="button"
          className="font-medium text-accent underline"
          onClick={() => navigate("masters")}
        >
          Add it in Catalogue
        </button>
        .
      </p>
    </div>
  );
}

function QuickCreateProduct({
  barcode,
  taxRates,
  onClose,
  onCreated,
}: {
  barcode: string | null;
  taxRates: TaxRate[];
  onClose: () => void;
  onCreated: (product: Product) => void;
}) {
  const [name, setName] = useState("");
  const [packSize, setPackSize] = useState("10");
  const [unitLabel, setUnitLabel] = useState("tablet");
  const [schedule, setSchedule] = useState("NONE");
  const [taxRateId, setTaxRateId] = useState<number | "">("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { errors, show } = useFieldErrors();

  const open = barcode !== null;
  const defaultTax =
    taxRates.find((rate) => rate.is_default === 1)?.id ?? taxRates[0]?.id ?? "";

  async function create() {
    if (!barcode) return;
    if (!show(name.trim() ? {} : { name: "Enter the medicine name." })) return;
    setError(null);
    setBusy(true);
    try {
      const created = await api.post<{ id: number }>("/products", {
        name,
        packSize: Math.max(1, Math.trunc(numberFromInput(packSize, 1))),
        unitLabel,
        schedule,
        taxRateId: taxRateId === "" ? defaultTax || null : Number(taxRateId),
        barcodes: [barcode],
        reorderLevelBase: 0,
      });
      onCreated({
        id: created.id,
        name,
        generic_name: null,
        manufacturer: null,
        pack_size: Math.max(1, Math.trunc(numberFromInput(packSize, 1))),
        unit_label: unitLabel,
        schedule,
        tax_rate_id: taxRateId === "" ? (defaultTax || null) : Number(taxRateId),
        hsn_code: null,
        reorder_level_base: 0,
        rate_bps: taxRates.find((rate) => rate.id === Number(taxRateId || defaultTax))?.rate_bps ?? 0,
        sellable_base: 0,
        barcodes: [barcode],
      });
      setName("");
      setBarcodeDefaults();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not create medicine";
      setError(message);
      notifyError(message);
    } finally {
      setBusy(false);
    }
  }

  function setBarcodeDefaults() {
    setPackSize("10");
    setUnitLabel("tablet");
    setSchedule("NONE");
    setTaxRateId("");
  }

  return (
    <Modal open={open} onClose={onClose} title="Quick-create medicine">
      <div className="space-y-3">
        <p className="text-xs text-muted">
          Barcode <span className="font-medium text-ink">{barcode}</span> is not in the
          catalogue. Create the medicine and it will be added to this purchase.
        </p>
        <Field label="Medicine name" required error={errors.name}>
          <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Paracetamol 500 mg" />
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Pack size">
            <Input inputMode="numeric" value={packSize} onChange={(event) => setPackSize(event.target.value)} />
          </Field>
          <Field label="Unit">
            <Input value={unitLabel} onChange={(event) => setUnitLabel(event.target.value)} />
          </Field>
          <Field label="Schedule">
            <Select value={schedule} onChange={(event) => setSchedule(event.target.value)}>
              <option value="NONE">None</option>
              <option value="H">H</option>
              <option value="H1">H1</option>
              <option value="X">X</option>
            </Select>
          </Field>
        </div>
        <Field label="GST rate">
          <Select
            value={taxRateId}
            onChange={(event) =>
              setTaxRateId(event.target.value ? Number(event.target.value) : "")
            }
          >
            <option value="">Default (12%)</option>
            {taxRates.map((rate) => (
              <option key={rate.id} value={rate.id}>
                {rate.name}
              </option>
            ))}
          </Select>
        </Field>
        <ErrorBanner message={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void create()} loading={busy} disabled={!name.trim()}>
            Create and add
          </Button>
        </div>
      </div>
    </Modal>
  );
}
