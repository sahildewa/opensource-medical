export type CancellableItem = {
  id: number;
  batchId: number;
  qtyBase: number;
  returnedQtyBase: number;
};

export type CancellationLine = {
  saleItemId: number;
  batchId: number;
  qtyBase: number;
};

/**
 * A cancellation puts back only the units that have not already been returned.
 * Each line names its own batch, so the exact original batch is restored.
 */
export function planCancellation(items: CancellableItem[]): CancellationLine[] {
  return items
    .map((item) => ({
      saleItemId: item.id,
      batchId: item.batchId,
      qtyBase: Math.max(0, item.qtyBase - item.returnedQtyBase),
    }))
    .filter((line) => line.qtyBase > 0);
}

export function cancellationMoney(input: {
  totalPaise: number;
  paidPaise: number;
}): { refundPaise: number; dueReversedPaise: number } {
  const total = Math.max(0, Math.trunc(input.totalPaise));
  const paid = Math.max(0, Math.min(Math.trunc(input.paidPaise), total));
  return { refundPaise: paid, dueReversedPaise: total - paid };
}
