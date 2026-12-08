import { isSellable } from "./expiry";

export type StockLot = {
  batchId: number;
  expiry: string;
  qtyOnHandBase: number;
};

export type FefoAllocation = {
  batchId: number;
  expiry: string;
  qtyBase: number;
};

export type FefoResult = {
  allocations: FefoAllocation[];
  allocatedBase: number;
  shortfallBase: number;
};

/**
 * First Expiry First Out. Expired lots are never allocated. Never allocates
 * more than a lot has on hand. Callers must still perform the stock update in
 * the same atomic database batch so a concurrent sale cannot oversell.
 */
export function allocateFefo(
  lots: StockLot[],
  qtyNeededBase: number,
  today: string
): FefoResult {
  if (!Number.isInteger(qtyNeededBase) || qtyNeededBase <= 0) {
    throw new Error("Quantity must be a positive integer");
  }

  const ordered = [...lots]
    .filter((lot) => lot.qtyOnHandBase > 0 && isSellable(lot.expiry, today))
    .sort((a, b) => {
      if (a.expiry !== b.expiry) return a.expiry < b.expiry ? -1 : 1;
      return a.batchId - b.batchId;
    });

  let remaining = qtyNeededBase;
  const allocations: FefoAllocation[] = [];

  for (const lot of ordered) {
    if (remaining === 0) break;
    const take = Math.min(lot.qtyOnHandBase, remaining);
    allocations.push({ batchId: lot.batchId, expiry: lot.expiry, qtyBase: take });
    remaining -= take;
  }

  return {
    allocations,
    allocatedBase: qtyNeededBase - remaining,
    shortfallBase: remaining,
  };
}

export function availableBase(lots: StockLot[], today: string): number {
  return lots
    .filter((lot) => lot.qtyOnHandBase > 0 && isSellable(lot.expiry, today))
    .reduce((total, lot) => total + lot.qtyOnHandBase, 0);
}
