export type MasterKind = "product" | "supplier" | "customer" | "doctor";

export const MASTER_KINDS: MasterKind[] = ["product", "supplier", "customer", "doctor"];

export type MasterAction = "delete" | "archive" | "blocked";

export type MasterDecision = {
  action: MasterAction;
  reason?: string;
};

/**
 * Unused records are removed for real. Records that appear in history are kept
 * but archived, so old bills and receipts still make sense. A medicine with
 * stock on hand is never archived or deleted.
 */
export function decideMasterAction(input: {
  kind: MasterKind;
  used: boolean;
  stockOnHand?: number;
}): MasterDecision {
  if (input.kind === "product" && (input.stockOnHand ?? 0) > 0) {
    return {
      action: "blocked",
      reason:
        "This medicine still has stock on hand. Sell, return or write off that stock before archiving it.",
    };
  }
  if (input.used) return { action: "archive" };
  return { action: "delete" };
}
