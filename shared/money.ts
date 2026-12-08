/**
 * All money is handled as integer paise. Never use floating point for stored
 * amounts; only convert at the UI/input boundary.
 */

export function paiseFromRupees(rupees: number): number {
  if (!Number.isFinite(rupees)) throw new Error("Invalid rupee amount");
  return Math.round(rupees * 100);
}

export function rupeesFromPaise(paise: number): number {
  return paise / 100;
}

export function formatPaise(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(paise));
  const rupees = Math.floor(abs / 100);
  const paisePart = String(abs % 100).padStart(2, "0");
  const grouped = String(rupees).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}₹${grouped}.${paisePart}`;
}

export type TaxSplit = {
  /** Portion of the inclusive gross that is taxable value. */
  taxablePaise: number;
  /** GST contained in the inclusive gross. */
  taxPaise: number;
  /** The original inclusive amount (taxable + tax). */
  grossPaise: number;
  rateBps: number;
};

/**
 * Split an MRP-inclusive gross amount into taxable value and GST.
 * rateBps is basis points, e.g. 12% = 1200.
 */
export function splitInclusiveTax(grossPaise: number, rateBps: number): TaxSplit {
  if (!Number.isInteger(grossPaise)) throw new Error("grossPaise must be an integer");
  if (!Number.isInteger(rateBps) || rateBps < 0) throw new Error("Invalid tax rate");
  if (rateBps === 0) {
    return { taxablePaise: grossPaise, taxPaise: 0, grossPaise, rateBps };
  }
  const taxablePaise = Math.round((grossPaise * 10_000) / (10_000 + rateBps));
  return {
    taxablePaise,
    taxPaise: grossPaise - taxablePaise,
    grossPaise,
    rateBps,
  };
}

/** Gross value for a base-unit quantity priced by pack. */
export function lineGrossPaise(
  mrpPaisePerPack: number,
  qtyBase: number,
  packSize: number
): number {
  if (packSize <= 0) throw new Error("packSize must be positive");
  return Math.round((mrpPaisePerPack * qtyBase) / packSize);
}

export function sumPaise(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}
