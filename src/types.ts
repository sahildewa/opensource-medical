export type Role = "admin" | "pharmacist" | "cashier";
export type SaleType = "counter" | "online" | "home_delivery";

export type User = {
  id: number;
  email: string;
  name: string;
  role: Role;
  is_active?: number;
};

export type ShopSettings = Record<string, string>;

export type AuthResponse = {
  user: User;
  csrfToken: string;
  shop: ShopSettings;
};

export type Product = {
  id: number;
  name: string;
  generic_name: string | null;
  manufacturer: string | null;
  pack_size: number;
  unit_label: string;
  schedule: string;
  tax_rate_id: number | null;
  hsn_code: string | null;
  reorder_level_base: number;
  rate_bps: number;
  tax_name?: string | null;
  sellable_base: number;
  barcodes?: string[];
};

export type TaxRate = {
  id: number;
  name: string;
  rate_bps: number;
  is_default: number;
};

export type Supplier = {
  id: number;
  name: string;
  phone: string | null;
  gstin: string | null;
  address: string | null;
  is_active: number;
  created_at: string;
};

export type Customer = {
  id: number;
  name: string;
  phone: string | null;
  address: string | null;
  credit_limit_paise: number;
  is_active?: number;
  created_at: string;
};

export type Doctor = {
  id: number;
  name: string;
  registration_no: string | null;
  phone: string | null;
  is_active?: number;
  created_at: string;
};

export type Catalogue = {
  products: Product[];
  taxRates: TaxRate[];
  suppliers: Supplier[];
  customers: Customer[];
  doctors: Doctor[];
  settings: ShopSettings;
  cachedAt: string;
};

export type StockBatch = {
  batch_id: number;
  batch_no: string;
  expiry: string;
  qty_on_hand_base: number;
  mrp_paise_per_pack: number;
  purchase_rate_paise_per_pack: number;
  product_id: number;
  name: string;
  pack_size: number;
  unit_label: string;
  schedule: string;
  reorder_level_base: number;
  rate_bps: number;
  supplier_id: number | null;
  supplier_name: string | null;
};

export type LowStockRow = {
  id: number;
  name: string;
  pack_size: number;
  unit_label: string;
  reorder_level_base: number;
  sellable_base: number;
};

export type SaleListItem = {
  id: number;
  bill_no: string;
  created_at: string;
  patient_name: string | null;
  total_paise: number;
  tax_paise: number;
  payment_status: "paid" | "partial" | "credit";
  status: "completed" | "cancelled";
  sale_type: SaleType;
  delivery_charge_paise: number;
  delivery_address: string | null;
  customer_id: number | null;
  customer_name: string | null;
  item_count: number;
  due_paise: number;
};

export type SaleItem = {
  id: number;
  sale_id: number;
  product_id: number;
  batch_id: number;
  product_name: string;
  unit_label: string | null;
  batch_no: string;
  expiry: string;
  qty_base: number;
  qty_packs: number;
  qty_loose: number;
  pack_size: number;
  mrp_paise_per_pack: number;
  unit_price_paise: number;
  tax_rate_bps: number;
  gross_paise: number;
  tax_paise: number;
  line_total_paise: number;
  returned_qty_base: number;
  schedule: string;
  prescriber_name: string | null;
  prescriber_reg_no: string | null;
};

export type Payment = {
  id: number;
  sale_id: number;
  method: string;
  amount_paise: number;
  reference: string | null;
  created_at: string;
};

export type Sale = {
  id: number;
  bill_no: string;
  customer_id: number | null;
  doctor_id: number | null;
  patient_name: string | null;
  patient_phone: string | null;
  prescription_no: string | null;
  subtotal_paise: number;
  tax_paise: number;
  discount_paise: number;
  total_paise: number;
  sale_type: SaleType;
  delivery_charge_paise: number;
  delivery_address: string | null;
  payment_status: "paid" | "partial" | "credit";
  status: "completed" | "cancelled";
  created_at: string;
  cancelled_at: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  doctor_name: string | null;
  doctor_reg_no: string | null;
  cashier_name: string | null;
};

export type ScheduleEntry = {
  id: number;
  sale_id: number;
  product_id: number;
  schedule: string;
  patient_name: string | null;
  prescriber_name: string | null;
  prescriber_reg_no: string | null;
  qty_base: number;
  register_no: string;
};

export type SaleCancellation = {
  id: number;
  sale_id: number;
  reason: string;
  refund_paise: number;
  due_reversed_paise: number;
  payment_methods: string | null;
  created_at: string;
};

export type SaleDetail = {
  sale: Sale;
  items: SaleItem[];
  payments: Payment[];
  schedule: ScheduleEntry[];
  cancellation?: SaleCancellation | null;
  idempotent?: boolean;
};

export type PreviewAllocation = {
  batchId: number;
  batchNo: string;
  expiry: string;
  qtyBase: number;
  qtyPacks: number;
  qtyLoose: number;
  mrpPaisePerPack: number;
  grossPaise: number;
  taxPaise: number;
  rateBps: number;
};

export type PreviewLine = {
  productId: number;
  productName: string;
  packSize: number;
  unitLabel: string;
  schedule: string;
  qtyBase: number;
  grossPaise: number;
  taxPaise: number;
  allocations: PreviewAllocation[];
};

export type SalePreview = {
  today: string;
  lines: PreviewLine[];
  totalPaise: number;
  taxPaise: number;
  maxRoundOffPaise?: number;
};

export type HeldBill = {
  id: number;
  label: string;
  payload: string;
  created_at: string;
  user_name: string | null;
};

export type SalesPeriodTotals = {
  bills: number;
  totalPaise: number;
  taxPaise: number;
};

export type DashboardData = {
  date: string;
  // Sales totals are only sent to an admin; they are absent for other roles.
  bills?: number;
  totalPaise?: number;
  taxPaise?: number;
  salesWeek?: SalesPeriodTotals;
  salesMonth?: SalesPeriodTotals;
  onlineBills: number;
  homeDeliveryBills: number;
  outOfStockCount: number;
  lowStockCount: number;
  reorderNotSetCount: number;
  stockAttentionCount: number;
  expiredCount: number;
  nearExpiryCount: number;
  creditDuePaise: number;
  recentSales: Array<{
    id: number;
    bill_no: string;
    total_paise: number;
    payment_status: "paid" | "partial" | "credit";
    created_at: string;
    patient_name: string | null;
  }>;
};

export type AlertsData = {
  today: string;
  lowStock: LowStockRow[];
  reorderNotSet: LowStockRow[];
  outOfStock: LowStockRow[];
  nearExpiry: Array<{
    batch_id: number;
    batch_no: string;
    expiry: string;
    qty_on_hand_base: number;
    name: string;
    pack_size: number;
    unit_label: string;
  }>;
  expired: Array<{
    batch_id: number;
    batch_no: string;
    expiry: string;
    qty_on_hand_base: number;
    name: string;
    pack_size: number;
    unit_label: string;
  }>;
};

export type PurchaseListItem = {
  id: number;
  supplier_id: number;
  invoice_no: string | null;
  invoice_date: string;
  total_paise: number;
  status: string;
  created_at: string;
  supplier_name: string;
  item_count: number;
};

export type PurchaseDetail = {
  purchase: PurchaseListItem & { user_name: string | null };
  items: Array<{
    id: number;
    product_id: number;
    product_name: string;
    batch_no: string;
    expiry: string;
    qty_base: number;
    free_qty_base: number;
    pack_size: number;
    mrp_paise_per_pack: number;
    purchase_rate_paise_per_pack: number;
    line_total_paise: number;
    unit_label: string;
  }>;
  idempotent?: boolean;
};

export type SupplierReturn = {
  id: number;
  note_no: string;
  supplier_id: number;
  supplier_name: string;
  supplier_phone: string | null;
  supplier_gstin: string | null;
  supplier_address: string | null;
  product_id: number;
  product_name: string;
  pack_size: number;
  unit_label: string;
  batch_id: number;
  batch_no: string;
  expiry: string;
  qty_base: number;
  reason: string;
  note: string | null;
  status: "sent" | "credit_received";
  claim_value_paise: number;
  credit_amount_paise: number | null;
  credit_received_at: string | null;
  user_name: string | null;
  supplier_balance_paise: number;
  created_at: string;
};

export type BarcodeLookup = {
  product: Product;
  barcode: string;
  gs1: {
    gtin?: string;
    expiry?: string;
    batchNo?: string;
    qty?: number;
    raw: string;
  } | null;
};
