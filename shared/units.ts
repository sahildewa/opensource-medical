/** Stock is always stored in base units (tablets, ml, sachets, ...). */

export function packsToBase(packs: number, packSize: number): number {
  if (!Number.isInteger(packs) || packs < 0) throw new Error("Packs must be a non-negative integer");
  if (!Number.isInteger(packSize) || packSize <= 0) throw new Error("Pack size must be positive");
  return packs * packSize;
}

export function baseToPacks(qtyBase: number, packSize: number): number {
  if (!Number.isInteger(qtyBase) || qtyBase < 0) throw new Error("Quantity must be a non-negative integer");
  if (!Number.isInteger(packSize) || packSize <= 0) throw new Error("Pack size must be positive");
  return Math.floor(qtyBase / packSize);
}

export function baseToLoose(qtyBase: number, packSize: number): number {
  return qtyBase - baseToPacks(qtyBase, packSize) * packSize;
}

export function packAndLooseToBase(
  packs: number,
  loose: number,
  packSize: number
): number {
  if (!Number.isInteger(loose) || loose < 0) throw new Error("Loose units must be a non-negative integer");
  if (loose >= packSize && packSize > 1) throw new Error("Loose units must be fewer than one pack");
  return packsToBase(packs, packSize) + loose;
}

export function formatQty(
  qtyBase: number,
  packSize: number,
  unitLabel = "unit"
): string {
  if (packSize <= 1) return `${qtyBase} ${unitLabel}`;
  const packs = baseToPacks(qtyBase, packSize);
  const loose = baseToLoose(qtyBase, packSize);
  const parts: string[] = [];
  if (packs > 0) parts.push(`${packs} pack${packs === 1 ? "" : "s"}`);
  if (loose > 0) parts.push(`${loose} ${unitLabel}${loose === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" + ") : `0 ${unitLabel}s`;
}
