export const PURCHASE_RETURN_REASONS = [
  "Expired",
  "Near expiry",
  "Damaged",
  "Wrong item",
  "Recall",
  "Other",
] as const;

export const WRITEOFF_REASONS = ["Expired", "Damaged", "Recall", "Other"] as const;

export type PurchaseReturnReason = (typeof PURCHASE_RETURN_REASONS)[number];
export type WriteoffReason = (typeof WRITEOFF_REASONS)[number];

export function isPurchaseReturnReason(value: string): value is PurchaseReturnReason {
  return (PURCHASE_RETURN_REASONS as readonly string[]).includes(value);
}

export function isWriteoffReason(value: string): value is WriteoffReason {
  return (WRITEOFF_REASONS as readonly string[]).includes(value);
}

/** A return or write-off can never take more than the batch has on hand. */
export function validateStockQty(qtyBase: number, onHandBase: number): string | null {
  if (!Number.isInteger(qtyBase) || qtyBase <= 0) {
    return "Enter a quantity greater than zero.";
  }
  if (qtyBase > onHandBase) {
    return `Only ${onHandBase} unit(s) are on hand in this batch.`;
  }
  return null;
}

export function supplierBalance(input: {
  purchasesPaise: number;
  creditedPaise: number;
}): number {
  return Math.max(0, Math.trunc(input.purchasesPaise) - Math.trunc(input.creditedPaise));
}
