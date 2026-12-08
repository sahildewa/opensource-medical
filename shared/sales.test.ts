import { describe, expect, it } from "vitest";
import { cancellationMoney, planCancellation } from "./sales";

describe("sale cancellation", () => {
  it("restores each remaining unit to its own exact batch", () => {
    const lines = planCancellation([
      { id: 11, batchId: 501, qtyBase: 10, returnedQtyBase: 3 },
      { id: 12, batchId: 502, qtyBase: 4, returnedQtyBase: 0 },
      { id: 13, batchId: 503, qtyBase: 2, returnedQtyBase: 2 },
    ]);
    expect(lines).toEqual([
      { saleItemId: 11, batchId: 501, qtyBase: 7 },
      { saleItemId: 12, batchId: 502, qtyBase: 4 },
    ]);
  });

  it("never restores more than was sold or repeats a fully returned line", () => {
    const lines = planCancellation([
      { id: 1, batchId: 9, qtyBase: 1, returnedQtyBase: 5 },
      { id: 2, batchId: 10, qtyBase: 0, returnedQtyBase: 0 },
    ]);
    expect(lines).toEqual([]);
  });

  it("splits the money into a paid refund and a reversed due", () => {
    expect(cancellationMoney({ totalPaise: 10_000, paidPaise: 4_000 })).toEqual({
      refundPaise: 4_000,
      dueReversedPaise: 6_000,
    });
    expect(cancellationMoney({ totalPaise: 2_000, paidPaise: 5_000 })).toEqual({
      refundPaise: 2_000,
      dueReversedPaise: 0,
    });
  });
});
