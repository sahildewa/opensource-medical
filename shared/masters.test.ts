import { describe, expect, it } from "vitest";
import { decideMasterAction } from "./masters";

describe("delete vs archive master rules", () => {
  it("deletes a record that was never used", () => {
    expect(decideMasterAction({ kind: "customer", used: false })).toEqual({
      action: "delete",
    });
    expect(decideMasterAction({ kind: "product", used: false, stockOnHand: 0 })).toEqual({
      action: "delete",
    });
  });

  it("archives a record that appears in history", () => {
    for (const kind of ["product", "supplier", "customer", "doctor"] as const) {
      expect(decideMasterAction({ kind, used: true, stockOnHand: 0 })).toEqual({
        action: "archive",
      });
    }
  });

  it("blocks a medicine that still has stock", () => {
    const decision = decideMasterAction({ kind: "product", used: true, stockOnHand: 5 });
    expect(decision.action).toBe("blocked");
    expect(decision.reason).toContain("stock on hand");
  });

  it("ignores stock for non-medicine records", () => {
    expect(decideMasterAction({ kind: "supplier", used: true, stockOnHand: 99 }).action).toBe(
      "archive"
    );
  });
});
