/**
 * Optional name and phone typed on a walk-in bill.
 *
 * These values are written to the sale's own `customer_name` / `customer_phone`
 * snapshot columns. They never create a `customers` row, so a walk-in name does
 * not appear in the customer dropdown or any customer list.
 */

export const WALK_IN_NAME_MAX = 80;
export const WALK_IN_PHONE_MIN_DIGITS = 7;
export const WALK_IN_PHONE_MAX_DIGITS = 15;

export type WalkInProblem = {
  field: "walkInName" | "walkInPhone";
  message: string;
};

export type SaleCustomerSnapshot = {
  name: string | null;
  phone: string | null;
};

/** Trim only: the printed bill keeps the name as the counter typed it. */
export function walkInText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

/** Digits typed in a phone field, ignoring spaces and a leading +. */
export function walkInPhoneDigits(value: unknown): number {
  if (typeof value !== "string") return 0;
  return value.replace(/\D/g, "").length;
}

/**
 * Returns the first problem with the optional walk-in fields, or null.
 * Blank fields are never a problem: a walk-in bill needs no name or phone.
 */
export function walkInProblem(
  nameValue: unknown,
  phoneValue: unknown
): WalkInProblem | null {
  if (
    nameValue !== undefined &&
    nameValue !== null &&
    typeof nameValue !== "string"
  ) {
    return { field: "walkInName", message: "Customer name must be text." };
  }
  if (
    phoneValue !== undefined &&
    phoneValue !== null &&
    typeof phoneValue !== "string"
  ) {
    return { field: "walkInPhone", message: "Phone must be text." };
  }

  const name = walkInText(nameValue);
  if (name && name.length > WALK_IN_NAME_MAX) {
    return {
      field: "walkInName",
      message: `Customer name must be ${WALK_IN_NAME_MAX} characters or fewer.`,
    };
  }

  const phone = walkInText(phoneValue);
  if (phone) {
    if (!/^[0-9+\s]+$/.test(phone)) {
      return {
        field: "walkInPhone",
        message: "Phone can only contain digits, spaces and +.",
      };
    }
    const digits = walkInPhoneDigits(phone);
    if (digits < WALK_IN_PHONE_MIN_DIGITS || digits > WALK_IN_PHONE_MAX_DIGITS) {
      return {
        field: "walkInPhone",
        message: `Enter a phone number with ${WALK_IN_PHONE_MIN_DIGITS} to ${WALK_IN_PHONE_MAX_DIGITS} digits.`,
      };
    }
  }

  return null;
}

/**
 * The customer name and phone stored on a sale.
 *
 * A saved customer always wins. Otherwise the typed walk-in values are kept as
 * they were, and blanks stay null so the bill prints "Walk-in".
 */
export function saleCustomerSnapshot(input: {
  customer: { name: string | null; phone: string | null } | null | undefined;
  walkInName?: unknown;
  walkInPhone?: unknown;
}): SaleCustomerSnapshot {
  if (input.customer) {
    return { name: input.customer.name, phone: input.customer.phone };
  }
  return {
    name: walkInText(input.walkInName),
    phone: walkInText(input.walkInPhone),
  };
}
