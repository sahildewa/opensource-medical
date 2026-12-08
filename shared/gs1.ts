import { ExpiryError, parseExpiry } from "./expiry";

/**
 * Minimal GS1 element-string parser for pharmacy packs.
 * Supports Application Identifiers:
 *   01 GTIN (14 digits)
 *   17 Expiry YYMMDD (6)
 *   10 Batch/lot (variable)
 *   30 Quantity (variable)
 *   11 Production date (6, ignored in output)
 *   13 Packaging date (6, ignored)
 *   15 Best before (6, parsed as expiry when 17 absent)
 *
 * Input may carry a symbology identifier (]C1, ]d2, ]Q3...), parentheses
 * from human-readable text, and group separators (\x1d / ASCII 29).
 */

export type Gs1Data = {
  gtin?: string;
  expiry?: string;
  batchNo?: string;
  qty?: number;
  raw: string;
};

const FNC1 = "\u001d";

export function gtinCheckDigit(gtin13: string): number {
  if (!/^\d{13}$/.test(gtin13)) throw new Error("GTIN must have 13 digits for check-digit maths");
  let sum = 0;
  for (let i = 0; i < 13; i++) {
    const digit = Number(gtin13[i]);
    // For a 13-digit payload the leftmost digit sits in an odd position from
    // the right, so it gets weight 3 (alternating 3,1,3,...).
    sum += i % 2 === 0 ? digit * 3 : digit * 1;
  }
  return (10 - (sum % 10)) % 10;
}

export function isValidGtin(gtin: string): boolean {
  if (!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(gtin)) return false;
  const digits = gtin.split("").map(Number);
  const given = digits.pop()!;
  let sum = 0;
  for (let i = digits.length - 1, weight = 3; i >= 0; i--, weight = weight === 3 ? 1 : 3) {
    sum += digits[i] * weight;
  }
  return (10 - (sum % 10)) % 10 === given;
}

function stripPrefix(raw: string): string {
  return raw.replace(/^\][A-Za-z]\d/, "").replace(/[\r\n\t]/g, "");
}

function normalise(input: string): string {
  const withSeparators = stripPrefix(input.trim())
    .split("\u001d")
    .join(FNC1)
    // Parenthesised AIs are human-readable separators. Turn each boundary
    // back into FNC1 so variable-length fields (10, 30) cannot swallow the
    // next AI when parentheses are removed.
    .replace(/\s*\(\s*(\d{2,4})\s*\)\s*/g, `${FNC1}$1`);
  return withSeparators.replace(new RegExp(`^${FNC1}+`), "");
}

/** True when the value looks like a GS1 element string rather than a plain barcode. */
export function looksLikeGs1(input: string): boolean {
  const value = normalise(input);
  return /^(01|17|10|30|11|13|15)\d/.test(value) && !/^\d{8,14}$/.test(value);
}

export function parseGs1(input: string): Gs1Data {
  const cleaned = normalise(input);
  const result: Gs1Data = { raw: input };

  let cursor = 0;
  while (cursor < cleaned.length) {
    if (cleaned[cursor] === FNC1) {
      cursor++;
      continue;
    }
    const ai = cleaned.slice(cursor, cursor + 2);
    if (!/^\d{2}$/.test(ai)) break;
    cursor += 2;

    if (ai === "01") {
      const gtin = cleaned.slice(cursor, cursor + 14);
      if (!/^\d{14}$/.test(gtin)) throw new Error("GS1 GTIN is incomplete");
      result.gtin = gtin;
      cursor += 14;
    } else if (ai === "17" || ai === "15" || ai === "11" || ai === "13") {
      const value = cleaned.slice(cursor, cursor + 6);
      if (!/^\d{6}$/.test(value)) throw new Error(`GS1 AI ${ai} date is incomplete`);
      if (ai === "17" || (ai === "15" && !result.expiry)) {
        try {
          result.expiry = parseExpiry(value);
        } catch (error) {
          if (error instanceof ExpiryError) {
            throw new Error(`GS1 AI ${ai}: ${error.message}`, { cause: error });
          }
          throw error;
        }
      }
      cursor += 6;
    } else if (ai === "10") {
      let end = cleaned.indexOf(FNC1, cursor);
      if (end === -1) end = cleaned.length;
      const batch = cleaned.slice(cursor, end);
      if (!batch) throw new Error("GS1 batch/lot is empty");
      result.batchNo = batch;
      cursor = end;
    } else if (ai === "30") {
      let end = cleaned.indexOf(FNC1, cursor);
      if (end === -1) end = cleaned.length;
      const qtyText = cleaned.slice(cursor, end);
      if (!/^\d+$/.test(qtyText)) throw new Error("GS1 quantity is invalid");
      result.qty = Number(qtyText);
      cursor = end;
    } else {
      // Unknown variable-length AI: stop rather than misparse package data.
      break;
    }
  }

  if (!result.gtin && !result.expiry && !result.batchNo) {
    throw new Error("No GS1 data found in barcode");
  }
  return result;
}
