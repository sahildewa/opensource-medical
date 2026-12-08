import { describe, expect, it } from "vitest";
import {
  isPurchaseReturnReason,
  isWriteoffReason,
  PURCHASE_RETURN_REASONS,
  supplierBalance,
  validateStockQty,
  WRITEOFF_REASONS,
} from "./returns";

describe("supplier returns and write-offs", () => {
  it("supports the agreed reason lists", () => {
    expect(PURCHASE_RETURN_REASONS).toEqual([
      "Expired",
      "Near expiry",
      "Damaged",
      "Wrong item",
      "Recall",
      "Other",
    ]);
    expect(WRITEOFF_REASONS).toEqual(["Expired", "Damaged", "Recall", "Other"]);
    expect(isPurchaseReturnReason("Recall")).toBe(true);
    expect(isPurchaseReturnReason("Gift")).toBe(false);
    expect(isWriteoffReason("Expired")).toBe(true);
    expect(isWriteoffReason("Wrong item")).toBe(false);
  });

  it("never allows more than the batch has on hand", () => {
    expect(validateStockQty(5, 5)).toBeNull();
    expect(validateStockQty(6, 5)).toContain("Only 5");
    expect(validateStockQty(0, 5)).not.toBeNull();
    expect(validateStockQty(1.5, 5)).not.toBeNull();
  });

  it("reduces the supplier balance by credits received", () => {
    expect(supplierBalance({ purchasesPaise: 100_000, creditedPaise: 25_000 })).toBe(75_000);
    expect(supplierBalance({ purchasesPaise: 1_000, creditedPaise: 2_000 })).toBe(0);
  });
});
