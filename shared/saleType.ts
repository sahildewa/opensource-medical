export type SaleType = "counter" | "online" | "home_delivery";

export const SALE_TYPES: Array<{ value: SaleType; label: string }> = [
  { value: "counter", label: "Counter" },
  { value: "online", label: "Online order" },
  { value: "home_delivery", label: "Home delivery" },
];

export function saleTypeLabel(value: string | null | undefined): string {
  return SALE_TYPES.find((entry) => entry.value === value)?.label ?? "Counter";
}

export type SaleTypeInput = {
  saleType: string;
  hasCustomer: boolean;
  customerPhone?: string | null;
  deliveryAddress?: string | null;
};

export type SaleTypeProblem = { field: "saleType" | "customer" | "deliveryAddress"; message: string };

/**
 * Online orders and home deliveries must be tied to a reachable customer.
 * Home delivery additionally needs the address the medicines go to.
 */
export function validateSaleType(input: SaleTypeInput): SaleTypeProblem | null {
  if (!SALE_TYPES.some((entry) => entry.value === input.saleType)) {
    return {
      field: "saleType",
      message: "Sale type must be Counter, Online order or Home delivery.",
    };
  }
  if (input.saleType === "counter") return null;
  if (!input.hasCustomer || !input.customerPhone?.trim()) {
    return {
      field: "customer",
      message: "Choose a customer with a phone number for an online or delivery bill.",
    };
  }
  if (input.saleType === "home_delivery" && !input.deliveryAddress?.trim()) {
    return {
      field: "deliveryAddress",
      message: "Enter the delivery address for a home delivery.",
    };
  }
  return null;
}
