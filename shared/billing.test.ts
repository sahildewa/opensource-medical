import { describe, expect, it } from "vitest";
import {
  BillingRuleError,
  computeBillTotals,
  CUSTOMER_SHORTFALL_MESSAGE,
  normaliseDiscount,
} from "./billing";

describe("bill discounts", () => {
  it("accepts an amount and a percentage discount", () => {
    expect(normaliseDiscount({ mode: "amount", value: 25 }, 10_000)).toBe(2_500);
    expect(normaliseDiscount({ mode: "percent", value: 10 }, 10_000)).toBe(1_000);
    expect(normaliseDiscount(null, 10_000)).toBe(0);
  });

  it("rejects discounts above the bill value or above 100%", () => {
    expect(() => normaliseDiscount({ mode: "amount", value: 101 }, 10_000)).toThrow(
      BillingRuleError
    );
    expect(() => normaliseDiscount({ mode: "percent", value: 101 }, 10_000)).toThrow(
      BillingRuleError
    );
  });

  it("reduces taxable value and GST in proportion to the discount", () => {
    const full = computeBillTotals({
      grossPaise: 11_200,
      taxPaise: 1_200,
      hasCustomer: false,
    });
    const discounted = computeBillTotals({
      grossPaise: 11_200,
      taxPaise: 1_200,
      discount: { mode: "amount", value: 5.6 },
      hasCustomer: false,
    });
    expect(discounted.totalPaise).toBe(10_640);
    expect(discounted.taxPaise).toBe(1_140);
    expect(discounted.taxablePaise).toBe(9_500);
    expect(discounted.totalPaise - discounted.taxPaise).toBe(discounted.taxablePaise);
    expect(full.totalPaise).toBe(11_200);
  });
});

describe("part payment rules", () => {
  it("writes off a shortfall up to the maximum round-off without a customer", () => {
    const totals = computeBillTotals({
      grossPaise: 10_000,
      taxPaise: 0,
      paidPaise: 9_900,
      maxRoundOffPaise: 1_000,
      hasCustomer: false,
    });
    expect(totals.roundOffPaise).toBe(100);
    expect(totals.discountPaise).toBe(0);
    expect(totals.duePaise).toBe(0);
    expect(totals.totalPaise).toBe(9_900);
    expect(totals.paymentStatus).toBe("paid");
  });

  it("refuses a larger shortfall without a customer and points at the customer field", () => {
    try {
      computeBillTotals({
        grossPaise: 10_000,
        taxPaise: 0,
        paidPaise: 5_000,
        maxRoundOffPaise: 1_000,
        hasCustomer: false,
      });
      throw new Error("expected a rule error");
    } catch (error) {
      expect(error).toBeInstanceOf(BillingRuleError);
      expect((error as BillingRuleError).field).toBe("customer");
      expect((error as BillingRuleError).message).toBe(CUSTOMER_SHORTFALL_MESSAGE);
    }
  });

  it("keeps the remainder as a due for a customer", () => {
    const totals = computeBillTotals({
      grossPaise: 10_000,
      taxPaise: 0,
      paidPaise: 4_000,
      hasCustomer: true,
    });
    expect(totals.duePaise).toBe(6_000);
    expect(totals.totalPaise).toBe(10_000);
    expect(totals.paymentStatus).toBe("partial");
  });

  it("treats an unpaid customer bill as credit", () => {
    const totals = computeBillTotals({
      grossPaise: 10_000,
      taxPaise: 0,
      paymentMethod: "credit",
      hasCustomer: true,
    });
    expect(totals.paidPaise).toBe(0);
    expect(totals.duePaise).toBe(10_000);
    expect(totals.paymentStatus).toBe("credit");
  });

  it("does not round off a credit bill without a customer", () => {
    expect(() =>
      computeBillTotals({
        grossPaise: 500,
        taxPaise: 0,
        paymentMethod: "credit",
        hasCustomer: false,
      })
    ).toThrow(BillingRuleError);
  });

  it("defaults to paid in full and rejects overpayment", () => {
    const totals = computeBillTotals({ grossPaise: 2_500, taxPaise: 300, hasCustomer: false });
    expect(totals.paidPaise).toBe(2_500);
    expect(totals.duePaise).toBe(0);
    expect(() =>
      computeBillTotals({
        grossPaise: 2_500,
        taxPaise: 300,
        paidPaise: 2_501,
        hasCustomer: false,
      })
    ).toThrow(BillingRuleError);
  });

  it("adds a delivery charge with its own GST", () => {
    const totals = computeBillTotals({
      grossPaise: 10_000,
      taxPaise: 1_000,
      deliveryChargePaise: 5_900,
      hasCustomer: true,
    });
    expect(totals.totalPaise).toBe(15_900);
    expect(totals.deliveryTaxPaise).toBe(900);
    expect(totals.taxPaise).toBe(1_900);
    expect(totals.taxablePaise).toBe(14_000);
  });
});
