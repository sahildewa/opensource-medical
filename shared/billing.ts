/**
 * Bill money rules shared by the API (authoritative) and the billing screen
 * (live preview). All amounts are integer paise.
 */

export type PaymentMethod = "cash" | "upi" | "card" | "credit";
export type DiscountMode = "amount" | "percent";
export type PaymentStatus = "paid" | "partial" | "credit";

export const DEFAULT_MAX_ROUNDOFF_PAISE = 1_000;
export const DELIVERY_GST_BPS = 1_800;

export const CUSTOMER_SHORTFALL_MESSAGE =
  "Paid amount is less than total. Choose a customer to keep the remaining amount as due, or add a discount.";

export class BillingRuleError extends Error {
  constructor(
    message: string,
    readonly field: "customer" | "discount" | "paid" | "delivery"
  ) {
    super(message);
    this.name = "BillingRuleError";
  }
}

export type DiscountInput = {
  mode: DiscountMode;
  value: number;
};

export type BillTotalsInput = {
  /** MRP-inclusive value of the medicines, before any discount. */
  grossPaise: number;
  /** GST contained in grossPaise. */
  taxPaise: number;
  discount?: DiscountInput | null;
  deliveryChargePaise?: number;
  /** null/undefined means "paid in full". */
  paidPaise?: number | null;
  paymentMethod?: PaymentMethod;
  maxRoundOffPaise?: number;
  hasCustomer: boolean;
};

export type BillTotals = {
  grossPaise: number;
  discountPaise: number;
  roundOffPaise: number;
  deliveryChargePaise: number;
  deliveryTaxPaise: number;
  taxablePaise: number;
  taxPaise: number;
  totalPaise: number;
  paidPaise: number;
  duePaise: number;
  paymentStatus: PaymentStatus;
};

function whole(value: number): number {
  return Math.max(0, Math.round(value));
}

export function normaliseDiscount(
  discount: DiscountInput | null | undefined,
  grossPaise: number
): number {
  if (!discount) return 0;
  const value = Number(discount.value);
  if (!Number.isFinite(value) || value < 0) {
    throw new BillingRuleError("Enter a valid discount.", "discount");
  }
  if (discount.mode === "percent") {
    if (value > 100) throw new BillingRuleError("Discount cannot be more than 100%.", "discount");
    return Math.min(grossPaise, Math.round((grossPaise * value) / 100));
  }
  const paise = Math.round(value * 100);
  if (paise > grossPaise) {
    throw new BillingRuleError("Discount cannot be more than the bill value.", "discount");
  }
  return paise;
}

/**
 * Applies an explicit discount, then a small shortfall round-off (up to the
 * configured maximum). A larger shortfall only becomes a due when a customer is
 * selected; otherwise the cashier must add a discount or choose a customer.
 */
export function computeBillTotals(input: BillTotalsInput): BillTotals {
  const grossPaise = whole(input.grossPaise);
  const grossTaxPaise = Math.min(grossPaise, whole(input.taxPaise));
  const deliveryChargePaise = whole(input.deliveryChargePaise ?? 0);
  const maxRoundOffPaise = whole(input.maxRoundOffPaise ?? DEFAULT_MAX_ROUNDOFF_PAISE);
  const method = input.paymentMethod ?? "cash";

  const discountPaise = normaliseDiscount(input.discount, grossPaise);
  const afterDiscount = grossPaise - discountPaise + deliveryChargePaise;

  let paidPaise =
    method === "credit"
      ? 0
      : input.paidPaise === null || input.paidPaise === undefined
        ? afterDiscount
        : whole(input.paidPaise);
  if (paidPaise > afterDiscount) {
    throw new BillingRuleError("Amount paid cannot exceed the bill total.", "paid");
  }

  let roundOffPaise = 0;
  let duePaise = 0;
  const shortfall = afterDiscount - paidPaise;
  if (shortfall > 0) {
    if (method !== "credit" && shortfall <= maxRoundOffPaise) {
      roundOffPaise = shortfall;
      paidPaise = afterDiscount;
    } else if (!input.hasCustomer) {
      throw new BillingRuleError(CUSTOMER_SHORTFALL_MESSAGE, "customer");
    } else {
      duePaise = shortfall;
    }
  }

  const totalPaise = afterDiscount - roundOffPaise;
  const medicinePortion = Math.max(0, grossPaise - discountPaise - roundOffPaise);
  const medicineTax =
    grossPaise > 0 ? Math.round((grossTaxPaise * medicinePortion) / grossPaise) : 0;
  const deliveryTaxPaise = Math.round(
    (deliveryChargePaise * DELIVERY_GST_BPS) / (10_000 + DELIVERY_GST_BPS)
  );
  const taxPaise = medicineTax + deliveryTaxPaise;

  return {
    grossPaise,
    discountPaise,
    roundOffPaise,
    deliveryChargePaise,
    deliveryTaxPaise,
    taxablePaise: totalPaise - taxPaise,
    taxPaise,
    totalPaise,
    paidPaise,
    duePaise,
    paymentStatus: duePaise === 0 ? "paid" : paidPaise > 0 ? "partial" : "credit",
  };
}

/** Total discount to store on the bill (explicit discount + round-off). */
export function storedDiscountPaise(totals: BillTotals): number {
  return totals.discountPaise + totals.roundOffPaise;
}
