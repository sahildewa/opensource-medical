import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import {
  ArrowRight,
  Minus,
  PauseCircle,
  PlayCircle,
  Plus,
  ScanLine,
  Search,
  Trash2,
  UserPlus,
} from "lucide-react";
import { ApiError, api } from "../api";
import { invalidateCatalogue, useCatalogue, useFetch } from "../hooks";
import { formatPaise, paiseFromRupees } from "../../shared/money";
import { formatQty } from "../../shared/units";
import {
  BillingRuleError,
  computeBillTotals,
  CUSTOMER_SHORTFALL_MESSAGE,
  DEFAULT_MAX_ROUNDOFF_PAISE,
  type BillTotals,
  type DiscountMode,
} from "../../shared/billing";
import { SALE_TYPES, validateSaleType, type SaleType } from "../../shared/saleType";
import { walkInProblem } from "../../shared/walkIn";
import type {
  BarcodeLookup,
  Customer,
  Doctor,
  HeldBill,
  Product,
  SaleDetail,
  SalePreview,
  ShopSettings,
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
} from "../components/ui";
import { CameraScanner } from "../components/CameraScanner";
import { CustomerForm } from "../components/CustomerForm";
import { ReceiptDialog } from "../components/Receipt";
import { notifyError } from "../components/Toast";
import { useFieldErrors, type FieldErrors } from "../lib/formErrors";
import { formatDateTime } from "../lib/format";
import { scheduleLabel } from "../lib/stock";

type CartItem = { productId: number; qtyBase: number };
type PaymentMethod = "cash" | "upi" | "card" | "credit";

type HeldPayload = {
  cart: CartItem[];
  customerId: number | null;
  walkInName?: string;
  walkInPhone?: string;
  doctorId: number | null;
  patientName: string;
  patientPhone: string;
  prescriptionNo: string;
  prescriberName: string;
  prescriberRegNo: string;
  paymentMethod: PaymentMethod;
  paidRupees: string;
  discountMode?: DiscountMode;
  discountValue?: string;
  saleType?: SaleType;
  deliveryAddress?: string;
  deliveryCharge?: string;
};

const PAYMENT_METHODS: Array<{ value: PaymentMethod; label: string }> = [
  { value: "cash", label: "Cash" },
  { value: "upi", label: "UPI" },
  { value: "card", label: "Card" },
  { value: "credit", label: "Credit / due" },
];

export function BillingPage({
  catalogueShop,
  navigate,
}: {
  catalogueShop: ShopSettings;
  navigate: (route: string) => void;
}) {
  const {
    catalogue,
    loading: catalogueLoading,
    error: catalogueError,
    reload: reloadCatalogue,
  } = useCatalogue();
  const held = useFetch<{ heldBills: HeldBill[] }>("/held-bills");

  const [query, setQuery] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [preview, setPreview] = useState<SalePreview | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scanBusy, setScanBusy] = useState(false);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [holdLabel, setHoldLabel] = useState("");
  const [holdBusy, setHoldBusy] = useState(false);

  const [customerId, setCustomerId] = useState<number | null>(null);
  const [walkInName, setWalkInName] = useState("");
  const [walkInPhone, setWalkInPhone] = useState("");
  const [doctorId, setDoctorId] = useState<number | null>(null);
  const [patientName, setPatientName] = useState("");
  const [patientPhone, setPatientPhone] = useState("");
  const [prescriptionNo, setPrescriptionNo] = useState("");
  const [prescriberName, setPrescriberName] = useState("");
  const [prescriberRegNo, setPrescriberRegNo] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [paidRupees, setPaidRupees] = useState("");
  const [discountMode, setDiscountMode] = useState<DiscountMode>("amount");
  const [discountValue, setDiscountValue] = useState("");
  const [saleType, setSaleType] = useState<SaleType>("counter");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryCharge, setDeliveryCharge] = useState("");
  const [customerModal, setCustomerModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState<SaleDetail | null>(null);
  const { errors, setErrors, clear, show } = useFieldErrors();
  const checkoutKey = useRef(crypto.randomUUID());
  const searchRef = useRef<HTMLInputElement>(null);

  const productMap = useMemo(
    () => new Map((catalogue?.products ?? []).map((product) => [product.id, product])),
    [catalogue]
  );

  const results = useMemo(() => {
    const products = catalogue?.products ?? [];
    const term = query.trim().toLowerCase();
    if (!term) return products.slice(0, 8);
    return products
      .filter(
        (product) =>
          product.name.toLowerCase().includes(term) ||
          (product.generic_name ?? "").toLowerCase().includes(term) ||
          (product.manufacturer ?? "").toLowerCase().includes(term) ||
          (product.barcodes ?? []).some((barcode) => barcode.includes(term))
      )
      .slice(0, 10);
  }, [catalogue, query]);

  const scheduleLines = preview?.lines.filter((line) => line.schedule !== "NONE") ?? [];
  const needsRegister = preview?.lines.some(
    (line) => line.schedule === "H1" || line.schedule === "X"
  ) ?? false;

  useEffect(() => {
    if (cart.length === 0) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const result = await api.post<SalePreview>("/sales/preview", { items: cart });
        if (!cancelled) {
          setPreview(result);
          setPreviewError(null);
        }
      } catch (caught) {
        if (!cancelled) {
          setPreviewError(caught instanceof Error ? caught.message : "Could not price the bill");
          setPreview(null);
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [cart]);

  function addProduct(product: Product, qtyBase = product.pack_size) {
    if (product.sellable_base <= 0) {
      setError(`${product.name} has no sellable stock. Receive stock first.`);
      return;
    }
    setError(null);
    setUnknownBarcode(null);
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(true);
    setCart((current) => {
      const existing = current.find((item) => item.productId === product.id);
      if (existing) {
        return current.map((item) =>
          item.productId === product.id
            ? { ...item, qtyBase: Math.min(item.qtyBase + qtyBase, 1_000_000) }
            : item
        );
      }
      return [...current, { productId: product.id, qtyBase }];
    });
    setQuery("");
    searchRef.current?.focus();
  }

  async function scanCode(raw: string) {
    const code = raw.trim();
    if (!code) return;
    setScanBusy(true);
    setError(null);
    try {
      const lookup = await api.get<BarcodeLookup>(`/barcode/${encodeURIComponent(code)}`);
      const qty = lookup.gs1?.qty && lookup.gs1.qty > 0 ? lookup.gs1.qty : lookup.product.pack_size;
      addProduct(lookup.product, qty);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 404) {
        setUnknownBarcode(code);
      } else {
        setError(caught instanceof Error ? caught.message : "Could not read that barcode");
      }
    } finally {
      setScanBusy(false);
    }
  }

  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== "Enter") return;
    event.preventDefault();
    if (results.length > 0) {
      addProduct(results[0]);
      return;
    }
    if (query.trim()) void scanCode(query);
  }

  function clearField(name: string) {
    setErrors((current) => {
      if (!current[name]) return current;
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  function changeQty(productId: number, qtyBase: number) {
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(true);
    setCart((current) =>
      qtyBase <= 0
        ? current.filter((item) => item.productId !== productId)
        : current.map((item) =>
            item.productId === productId ? { ...item, qtyBase } : item
          )
    );
  }

  function payload(): HeldPayload {
    return {
      cart,
      customerId,
      walkInName,
      walkInPhone,
      doctorId,
      patientName,
      patientPhone,
      prescriptionNo,
      prescriberName,
      prescriberRegNo,
      paymentMethod,
      paidRupees,
      discountMode,
      discountValue,
      saleType,
      deliveryAddress,
      deliveryCharge,
    };
  }

  function resetBill() {
    clear();
    setCart([]);
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(false);
    setCustomerId(null);
    setWalkInName("");
    setWalkInPhone("");
    setDoctorId(null);
    setPatientName("");
    setPatientPhone("");
    setPrescriptionNo("");
    setPrescriberName("");
    setPrescriberRegNo("");
    setPaidRupees("");
    setPaymentMethod("cash");
    setDiscountValue("");
    setDiscountMode("amount");
    setSaleType("counter");
    setDeliveryAddress("");
    setDeliveryCharge("");
    setError(null);
    checkoutKey.current = crypto.randomUUID();
    searchRef.current?.focus();
  }

  async function completeSale() {
    if (cart.length === 0) return;
    const selectedCustomer = customers.find((entry) => entry.id === customerId) ?? null;
    const typeProblem = validateSaleType({
      saleType,
      hasCustomer: Boolean(customerId),
      customerPhone: selectedCustomer?.phone ?? null,
      deliveryAddress,
    });
    const walkInIssue = customerId ? null : walkInProblem(walkInName, walkInPhone);
    const found: FieldErrors = {
      ...(typeProblem ? { [typeProblem.field]: typeProblem.message } : {}),
      ...(walkInIssue ? { [walkInIssue.field]: walkInIssue.message } : {}),
      ...(deliveryCharge.trim() !== "" &&
      (!Number.isFinite(Number(deliveryCharge)) || Number(deliveryCharge) < 0)
        ? { deliveryCharge: "Enter a valid delivery charge." }
        : {}),
      ...(needsRegister
        ? {
          ...(patientName.trim()
            ? {}
            : { patientName: "Required for Schedule H1/X medicines." }),
          ...(prescriberName.trim()
            ? {}
            : { prescriberName: "Required for Schedule H1/X medicines." }),
          ...(prescriberRegNo.trim()
            ? {}
            : { prescriberRegNo: "Required for Schedule H1/X medicines." }),
          }
        : {}),
    };
    if (bill.error) {
      const field = bill.error.field === "paid" ? "paid" : bill.error.field;
      found[field] = bill.error.message;
    }
    if (!show(found)) return;
    setBusy(true);
    setError(null);
    try {
      const paidPaise =
        paymentMethod === "credit"
          ? 0
          : paidRupees.trim() === ""
            ? undefined
            : paiseFromRupees(Number(paidRupees));
      const discount =
        discountValue.trim() !== "" && Number(discountValue) > 0
          ? { mode: discountMode, value: Number(discountValue) }
          : undefined;
      const detail = await api.post<SaleDetail>(
        "/sales",
        {
          items: cart,
          customerId,
          walkInName: customerId ? undefined : walkInName || undefined,
          walkInPhone: customerId ? undefined : walkInPhone || undefined,
          doctorId,
          patientName: patientName || undefined,
          patientPhone: patientPhone || undefined,
          prescriptionNo: prescriptionNo || undefined,
          prescriberName: prescriberName || undefined,
          prescriberRegNo: prescriberRegNo || undefined,
          paymentMethod,
          paidPaise,
          discount,
          saleType,
          deliveryAddress: saleType === "home_delivery" ? deliveryAddress : undefined,
          deliveryChargePaise:
            saleType === "home_delivery" && deliveryCharge.trim() !== ""
              ? paiseFromRupees(Number(deliveryCharge) || 0)
              : 0,
        },
        { "idempotency-key": checkoutKey.current }
      );
      setReceipt(detail);
      resetBill();
      invalidateCatalogue();
      void reloadCatalogue(true);
      held.reload();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "Could not complete the bill";
      setError(message);
      notifyError(message);
      if (message === CUSTOMER_SHORTFALL_MESSAGE) {
        setErrors({ customer: message });
        scrollToCustomer();
      }
      if (caught instanceof ApiError && caught.status === 409) {
        void reloadCatalogue(true);
      }
    } finally {
      setBusy(false);
    }
  }

  async function holdBill() {
    if (cart.length === 0) return;
    setHoldBusy(true);
    setError(null);
    try {
      await api.post("/held-bills", {
        label: holdLabel.trim() || `Held ${new Date().toLocaleTimeString("en-IN")}`,
        payload: payload(),
      });
      setHoldLabel("");
      resetBill();
      held.reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not hold this bill");
    } finally {
      setHoldBusy(false);
    }
  }

  async function resumeBill(bill: HeldBill) {
    try {
      const data = JSON.parse(bill.payload) as HeldPayload;
      setCart(Array.isArray(data.cart) ? data.cart : []);
      setPreview(null);
      setPreviewError(null);
      setPreviewLoading(true);
      setCustomerId(data.customerId ?? null);
      setWalkInName(data.walkInName ?? "");
      setWalkInPhone(data.walkInPhone ?? "");
      setDoctorId(data.doctorId ?? null);
      setPatientName(data.patientName ?? "");
      setPatientPhone(data.patientPhone ?? "");
      setPrescriptionNo(data.prescriptionNo ?? "");
      setPrescriberName(data.prescriberName ?? "");
      setPrescriberRegNo(data.prescriberRegNo ?? "");
      setPaymentMethod(data.paymentMethod ?? "cash");
      setPaidRupees(data.paidRupees ?? "");
      setDiscountMode(data.discountMode ?? "amount");
      setDiscountValue(data.discountValue ?? "");
      setSaleType(data.saleType ?? "counter");
      setDeliveryAddress(data.deliveryAddress ?? "");
      setDeliveryCharge(data.deliveryCharge ?? "");
      await api.delete(`/held-bills/${bill.id}`);
      held.reload();
      setHeldOpen(false);
      setError(null);
    } catch {
      setError("That held bill is unreadable and was left untouched.");
    }
  }

  async function deleteHeld(bill: HeldBill) {
    try {
      await api.delete(`/held-bills/${bill.id}`);
      held.reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not remove held bill");
    }
  }

  const customers: Customer[] = catalogue?.customers ?? [];
  const doctors: Doctor[] = catalogue?.doctors ?? [];
  const maxRoundOffPaise = (() => {
    const fromPreview = Number(preview?.maxRoundOffPaise);
    if (preview?.maxRoundOffPaise !== undefined && Number.isFinite(fromPreview)) {
      return fromPreview;
    }
    const fromSettings = Number(catalogue?.settings?.max_roundoff_paise);
    return Number.isFinite(fromSettings) && fromSettings >= 0
      ? fromSettings
      : DEFAULT_MAX_ROUNDOFF_PAISE;
  })();

  const selectedCustomer = customers.find((entry) => entry.id === customerId) ?? null;
  const saleTypeProblem = validateSaleType({
    saleType,
    hasCustomer: Boolean(customerId),
    customerPhone: selectedCustomer?.phone ?? null,
    deliveryAddress,
  });

  const bill = (() => {
    if (!preview) return { totals: null as BillTotals | null, error: null as BillingRuleError | null };
    try {
      return {
        totals: computeBillTotals({
          grossPaise: preview.totalPaise,
          taxPaise: preview.taxPaise,
          discount:
            discountValue.trim() !== "" && Number(discountValue) > 0
              ? { mode: discountMode, value: Number(discountValue) }
              : null,
          deliveryChargePaise:
            saleType === "home_delivery"
              ? paiseFromRupees(Number(deliveryCharge) || 0)
              : 0,
          paidPaise:
            paymentMethod === "credit"
              ? 0
              : paidRupees.trim() === ""
                ? null
                : paiseFromRupees(Number(paidRupees) || 0),
          paymentMethod,
          maxRoundOffPaise,
          hasCustomer: customerId !== null,
        }),
        error: null,
      };
    } catch (caught) {
      return {
        totals: null,
        error:
          caught instanceof BillingRuleError
            ? caught
            : new BillingRuleError("Could not price this bill.", "paid"),
      };
    }
  })();

  const totalPaise = bill.totals?.totalPaise ?? preview?.totalPaise ?? 0;
  const taxPaise = bill.totals?.taxPaise ?? preview?.taxPaise ?? 0;
  const discountPaise = bill.totals?.discountPaise ?? 0;
  const roundOffPaise = bill.totals?.roundOffPaise ?? 0;
  const duePaise = bill.totals?.duePaise ?? 0;

  function scrollToCustomer() {
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLElement>('[data-customer-field]')?.scrollIntoView({
        block: "center",
        behavior: "smooth",
      });
    });
  }

  function clearFieldError(name: string) {
    clearField(name);
  }

  return (
    <div>
      <PageHeader
        title="Billing"
        subtitle="Scan or search, then complete the sale. FEFO is applied by the server."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setHeldOpen(true)}>
              <PauseCircle className="h-4 w-4" /> Held ({held.data?.heldBills.length ?? 0})
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setCameraOpen(true)}>
              <ScanLine className="h-4 w-4" /> Scan
            </Button>
          </>
        }
      />

      <ErrorBanner message={error ?? catalogueError ?? previewError} />

      {unknownBarcode ? (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 border-warn/30 bg-warn-soft p-3">
          <div>
            <p className="text-sm font-medium text-warn">Unknown barcode: {unknownBarcode}</p>
            <p className="text-xs text-warn/80">
              Not in the catalogue yet. Create the medicine, then bill it.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => {
                sessionStorage.setItem("medistore.pendingBarcode", unknownBarcode);
                navigate("masters");
              }}
            >
              Create medicine
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setUnknownBarcode(null)}>
              Dismiss
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(340px,1fr)]">
        <div className="space-y-4">
          <Card className="p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <Input
                ref={searchRef}
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={onSearchKeyDown}
                placeholder="Scan barcode or search medicine…"
                className="h-12 pl-9 pr-24"
                aria-label="Search medicine or scan barcode"
              />
              <div className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-1">
                {scanBusy ? (
                  <span className="pr-1 text-[10px] text-muted">Scanning…</span>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setCameraOpen(true)}
                  aria-label="Open camera scanner"
                >
                  <ScanLine className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {catalogueLoading && !catalogue ? (
              <Spinner label="Loading catalogue" />
            ) : results.length === 0 ? (
              <div className="px-2 py-6 text-center text-sm text-muted">
                No medicine matches “{query}”. Press Enter to try it as a barcode.
              </div>
            ) : (
              <ul className="mt-2 max-h-64 divide-y divide-line overflow-y-auto">
                {results.map((product) => (
                  <li key={product.id}>
                    <button
                      type="button"
                      onClick={() => addProduct(product)}
                      className="flex w-full items-center justify-between gap-3 rounded-lg px-2 py-2 text-left hover:bg-paper"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{product.name}</p>
                        <p className="text-[11px] text-muted">
                          {product.pack_size} {product.unit_label}/pack · GST{" "}
                          {(product.rate_bps / 100).toFixed(0)}%
                          {product.schedule !== "NONE"
                            ? ` · ${scheduleLabel(product.schedule)}`
                            : ""}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Badge tone={product.sellable_base > 0 ? "ok" : "danger"}>
                          {product.sellable_base} {product.unit_label}(s)
                        </Badge>
                        <Plus className="h-4 w-4 text-accent" />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="text-sm font-semibold">Current bill</h2>
              {cart.length > 0 ? (
                <Button variant="ghost" size="sm" onClick={resetBill}>
                  Clear
                </Button>
              ) : null}
            </div>
            {cart.length === 0 ? (
              <EmptyState
                title="No items yet"
                description="Scan a barcode or search above. Expired batches are never used."
              />
            ) : (
              <ul className="divide-y divide-line">
                {cart.map((item) => {
                  const product = productMap.get(item.productId);
                  const line = preview?.lines.find(
                    (entry) => entry.productId === item.productId
                  );
                  const packSize = product?.pack_size ?? line?.packSize ?? 1;
                  const unitLabel = product?.unit_label ?? line?.unitLabel ?? "unit";
                  return (
                    <li key={item.productId} className="px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">
                            {product?.name ?? line?.productName ?? `Medicine #${item.productId}`}
                          </p>
                          <p className="text-[11px] text-muted">
                            {formatQty(item.qtyBase, packSize, unitLabel)}
                          </p>
                        </div>
                        <p className="num text-sm font-medium">
                          {line ? formatPaise(line.grossPaise) : "…"}
                        </p>
                      </div>
                      {line ? (
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {line.allocations.map((part) => (
                            <span
                              key={part.batchId}
                              className="rounded-md bg-paper px-1.5 py-0.5 text-[10px] text-muted"
                              title={`Expiry ${part.expiry}`}
                            >
                              {part.batchNo} · exp {part.expiry} · {part.qtyBase}{" "}
                              {unitLabel}(s)
                            </span>
                          ))}
                        </div>
                      ) : null}
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <div className="inline-flex items-center rounded-lg border border-line">
                          <button
                            type="button"
                            className="px-2.5 py-1.5 text-muted hover:bg-paper"
                            onClick={() => changeQty(item.productId, item.qtyBase - 1)}
                            aria-label="Decrease quantity"
                          >
                            <Minus className="h-3.5 w-3.5" />
                          </button>
                          <input
                            value={item.qtyBase}
                            onChange={(event) => {
                              const next = Number(event.target.value);
                              if (Number.isFinite(next)) changeQty(item.productId, Math.trunc(next));
                            }}
                            inputMode="numeric"
                            className="w-14 border-x border-line bg-transparent px-1 py-1 text-center text-xs num focus:outline-none"
                            aria-label="Quantity in base units"
                          />
                          <button
                            type="button"
                            className="px-2.5 py-1.5 text-muted hover:bg-paper"
                            onClick={() => changeQty(item.productId, item.qtyBase + 1)}
                            aria-label="Increase quantity"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            changeQty(
                              item.productId,
                              item.qtyBase + (product?.pack_size ?? 1)
                            )
                          }
                        >
                          + 1 pack
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => changeQty(item.productId, 0)}
                          aria-label="Remove item"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {cart.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 border-t border-line p-3">
                <Input
                  value={holdLabel}
                  onChange={(event) => setHoldLabel(event.target.value)}
                  placeholder="Hold label (optional)"
                  className="h-9 max-w-[220px]"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void holdBill()}
                  loading={holdBusy}
                  disabled={cart.length === 0}
                >
                  <PauseCircle className="h-4 w-4" /> Hold bill
                </Button>
              </div>
            ) : null}
          </Card>
        </div>

        <div className="space-y-4 self-start lg:sticky lg:top-4">
          <Card className="p-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Bill summary</h2>
              {previewLoading ? (
                <span className="text-[11px] text-muted">Pricing…</span>
              ) : preview ? (
                <Badge tone="ok">FEFO checked</Badge>
              ) : null}
            </div>

            <dl className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between text-muted">
                <dt>Taxable value</dt>
                <dd className="num">{formatPaise(totalPaise - taxPaise)}</dd>
              </div>
              <div className="flex justify-between text-muted">
                <dt>GST (included)</dt>
                <dd className="num">{formatPaise(taxPaise)}</dd>
              </div>
              {discountPaise > 0 ? (
                <div className="flex justify-between text-ok">
                  <dt>Discount</dt>
                  <dd className="num">-{formatPaise(discountPaise)}</dd>
                </div>
              ) : null}
              {roundOffPaise > 0 ? (
                <div className="flex justify-between text-ok">
                  <dt>Round-off</dt>
                  <dd className="num">-{formatPaise(roundOffPaise)}</dd>
                </div>
              ) : null}
              {(bill.totals?.deliveryChargePaise ?? 0) > 0 ? (
                <div className="flex justify-between text-muted">
                  <dt>Delivery charge</dt>
                  <dd className="num">
                    {formatPaise(bill.totals?.deliveryChargePaise ?? 0)}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between border-t border-line pt-2 text-base font-semibold">
                <dt>Total</dt>
                <dd className="num">{formatPaise(totalPaise)}</dd>
              </div>
              {duePaise > 0 ? (
                <div className="flex justify-between text-xs font-medium text-danger">
                  <dt>Balance due</dt>
                  <dd className="num">{formatPaise(duePaise)}</dd>
                </div>
              ) : null}
            </dl>

            <div className="mt-4 space-y-3">
              <div data-customer-field className="flex items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Field
                    label="Customer"
                    error={
                      errors.customer ??
                      (bill.error?.field === "customer" ? bill.error.message : null) ??
                      (saleTypeProblem?.field === "customer"
                        ? saleTypeProblem.message
                        : null)
                    }
                  >
                    <Select
                      value={customerId ?? ""}
                      onChange={(event) => {
                        setCustomerId(event.target.value ? Number(event.target.value) : null);
                        setWalkInName("");
                        setWalkInPhone("");
                        clearFieldError("walkInName");
                        clearFieldError("walkInPhone");
                        clearFieldError("customer");
                      }}
                    >
                      <option value="">Walk-in</option>
                      {customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.name}
                          {customer.phone ? ` · ${customer.phone}` : ""}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setCustomerModal(true)}
                  className="mb-[1px] shrink-0"
                >
                  <UserPlus className="h-4 w-4" /> New
                </Button>
              </div>

              {customerId === null ? (
                <div className="grid grid-cols-2 gap-2">
                  <Field
                    label="Customer name"
                    hint="optional"
                    error={errors.walkInName}
                  >
                    <Input
                      value={walkInName}
                      onChange={(event) => {
                        setWalkInName(event.target.value);
                        clearFieldError("walkInName");
                      }}
                      placeholder="Name for this bill"
                      maxLength={80}
                    />
                  </Field>
                  <Field label="Phone" hint="optional" error={errors.walkInPhone}>
                    <Input
                      value={walkInPhone}
                      onChange={(event) => {
                        setWalkInPhone(event.target.value);
                        clearFieldError("walkInPhone");
                      }}
                      inputMode="tel"
                      placeholder="Mobile number"
                    />
                  </Field>
                </div>
              ) : null}

              <Field
                label="Sale type"
                error={
                  errors.saleType ??
                  (saleTypeProblem?.field === "saleType" ? saleTypeProblem.message : null)
                }
              >
                <Select
                  value={saleType}
                  onChange={(event) => {
                    const value = event.target.value as SaleType;
                    setSaleType(value);
                    clearFieldError("saleType");
                    clearFieldError("customer");
                    if (value !== "home_delivery") {
                      setDeliveryAddress("");
                      setDeliveryCharge("");
                      clearFieldError("deliveryAddress");
                      clearFieldError("deliveryCharge");
                    }
                  }}
                >
                  {SALE_TYPES.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </Select>
              </Field>

              {saleType === "home_delivery" ? (
                <>
                  <Field
                    label="Delivery address"
                    required
                    error={
                      errors.deliveryAddress ??
                      (saleTypeProblem?.field === "deliveryAddress"
                        ? saleTypeProblem.message
                        : null)
                    }
                  >
                    <Input
                      value={deliveryAddress}
                      onChange={(event) => {
                        setDeliveryAddress(event.target.value);
                        clearFieldError("deliveryAddress");
                      }}
                      placeholder="House, street, area"
                    />
                  </Field>
                  <Field
                    label="Delivery charge (₹)"
                    hint="optional, added to the total with GST"
                    error={errors.deliveryCharge}
                  >
                    <Input
                      inputMode="decimal"
                      value={deliveryCharge}
                      onChange={(event) => {
                        setDeliveryCharge(event.target.value);
                        clearFieldError("deliveryCharge");
                      }}
                      placeholder="0.00"
                    />
                  </Field>
                </>
              ) : null}

              <div className="grid grid-cols-[110px_minmax(0,1fr)] gap-2">
                <Field label="Discount">
                  <Select
                    value={discountMode}
                    onChange={(event) => setDiscountMode(event.target.value as DiscountMode)}
                  >
                    <option value="amount">₹ amount</option>
                    <option value="percent">%</option>
                  </Select>
                </Field>
                <Field
                  label={discountMode === "amount" ? "Discount / round-off (₹)" : "Discount (%)"}
                  hint={`up to ${formatPaise(maxRoundOffPaise)} auto round-off`}
                  error={
                    errors.discount ??
                    (bill.error?.field === "discount" ? bill.error.message : null)
                  }
                >
                  <Input
                    inputMode="decimal"
                    value={discountValue}
                    onChange={(event) => {
                      setDiscountValue(event.target.value);
                      clearFieldError("discount");
                    }}
                    placeholder="0"
                  />
                </Field>
              </div>

              <Field label="Payment method">
                <Select
                  value={paymentMethod}
                  onChange={(event) => setPaymentMethod(event.target.value as PaymentMethod)}
                >
                  {PAYMENT_METHODS.map((method) => (
                    <option key={method.value} value={method.value}>
                      {method.label}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field
                label="Amount paid (₹)"
                hint={
                  paymentMethod === "credit"
                    ? "No payment collected"
                    : "blank = full amount"
                }
                error={
                  errors.paid ?? (bill.error?.field === "paid" ? bill.error.message : null)
                }
              >
                <Input
                  inputMode="decimal"
                  value={paidRupees}
                  onChange={(event) => {
                    setPaidRupees(event.target.value);
                    clearFieldError("paid");
                  }}
                  placeholder={preview ? (totalPaise / 100).toFixed(2) : "0.00"}
                  disabled={paymentMethod === "credit"}
                />
              </Field>
            </div>

            {scheduleLines.length > 0 ? (
              <div className="mt-4 space-y-3 rounded-xl border border-warn/30 bg-warn-soft/60 p-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="text-xs font-semibold text-warn">Prescription required</p>
                  {scheduleLines.map((line) => (
                    <Badge key={line.productId} tone="warn">
                      {line.productName} · {line.schedule}
                    </Badge>
                  ))}
                </div>
                <Field
                  label="Patient name"
                  required={needsRegister}
                  error={errors.patientName}
                >
                  <Input
                    value={patientName}
                    onChange={(event) => {
                      setPatientName(event.target.value);
                      clearField("patientName");
                    }}
                    placeholder="Name on prescription"
                  />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Patient phone">
                    <Input
                      value={patientPhone}
                      onChange={(event) => setPatientPhone(event.target.value)}
                      inputMode="tel"
                    />
                  </Field>
                  <Field label="Prescription no.">
                    <Input
                      value={prescriptionNo}
                      onChange={(event) => setPrescriptionNo(event.target.value)}
                    />
                  </Field>
                </div>
                <Field label="Doctor">
                  <Select
                    value={doctorId ?? ""}
                    onChange={(event) =>
                      setDoctorId(event.target.value ? Number(event.target.value) : null)
                    }
                  >
                    <option value="">Not selected</option>
                    {doctors.map((doctor) => (
                      <option key={doctor.id} value={doctor.id}>
                        {doctor.name}
                        {doctor.registration_no ? ` · ${doctor.registration_no}` : ""}
                      </option>
                    ))}
                  </Select>
                </Field>
                {needsRegister ? (
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Prescriber name" required error={errors.prescriberName}>
                      <Input
                        value={prescriberName}
                        onChange={(event) => {
                          setPrescriberName(event.target.value);
                          clearField("prescriberName");
                        }}
                      />
                    </Field>
                    <Field label="Prescriber reg. no." required error={errors.prescriberRegNo}>
                      <Input
                        value={prescriberRegNo}
                        onChange={(event) => {
                          setPrescriberRegNo(event.target.value);
                          clearField("prescriberRegNo");
                        }}
                      />
                    </Field>
                  </div>
                ) : null}
              </div>
            ) : null}

            <Button
              size="lg"
              className="mt-4 w-full"
              onClick={() => void completeSale()}
              loading={busy}
              disabled={cart.length === 0 || previewLoading || !preview}
            >
              Complete sale <ArrowRight className="h-4 w-4" />
            </Button>
            <p className="mt-2 text-center text-[10px] text-muted">
              Stock and payment are written in one atomic transaction.
            </p>
          </Card>

          <Card className="p-4">
            <h2 className="text-sm font-semibold">Held bills</h2>
            {held.loading && !held.data ? (
              <Spinner label="Loading" />
            ) : (held.data?.heldBills.length ?? 0) === 0 ? (
              <p className="mt-1 text-xs text-muted">Nothing on hold.</p>
            ) : (
              <ul className="mt-2 space-y-2">
                {held.data?.heldBills.slice(0, 3).map((bill) => (
                  <li key={bill.id} className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">{bill.label}</p>
                      <p className="text-[10px] text-muted">{formatDateTime(bill.created_at)}</p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => void resumeBill(bill)}
                    >
                      <PlayCircle className="h-3.5 w-3.5" /> Resume
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {(held.data?.heldBills.length ?? 0) > 3 ? (
              <Button variant="ghost" size="sm" className="mt-2" onClick={() => setHeldOpen(true)}>
                View all held bills
              </Button>
            ) : null}
          </Card>
        </div>
      </div>

      <CameraScanner
        key={cameraOpen ? "camera-open" : "camera-closed"}
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onScan={(code) => void scanCode(code)}
      />

      <Modal
        open={heldOpen}
        onClose={() => setHeldOpen(false)}
        title="Held bills"
        wide
      >
        {(held.data?.heldBills.length ?? 0) === 0 ? (
          <EmptyState title="No held bills" description="Hold a bill from the counter to park it here." />
        ) : (
          <ul className="divide-y divide-line">
            {held.data?.heldBills.map((bill) => (
              <li key={bill.id} className="flex items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{bill.label}</p>
                  <p className="text-[11px] text-muted">
                    {formatDateTime(bill.created_at)} · {bill.user_name ?? "staff"}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => void resumeBill(bill)}>
                    <PlayCircle className="h-3.5 w-3.5" /> Resume
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void deleteHeld(bill)}
                    aria-label="Delete held bill"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Modal>

      <ReceiptDialog
        detail={receipt}
        shop={catalogueShop}
        onClose={() => setReceipt(null)}
      />

      <CustomerForm
        key={customerModal ? "new-customer" : "customer-closed"}
        open={customerModal}
        value={null}
        showCredit={false}
        onClose={() => setCustomerModal(false)}
        onSaved={async (customer) => {
          setCustomerModal(false);
          setCustomerId(customer.id);
          clearFieldError("customer");
          invalidateCatalogue();
          await reloadCatalogue(true);
        }}
      />

    </div>
  );
}
