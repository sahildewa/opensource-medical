import type { Role } from "./types";

export type NavKey =
  | "dashboard"
  | "billing"
  | "sales"
  | "stock"
  | "purchases"
  | "masters"
  | "settings";

export const NAV_ITEMS: Array<{
  key: NavKey;
  label: string;
  roles: Role[];
  short: string;
}> = [
  { key: "dashboard", label: "Dashboard", roles: ["admin", "pharmacist", "cashier"], short: "Today" },
  { key: "billing", label: "Billing", roles: ["admin", "pharmacist", "cashier"], short: "Bill" },
  { key: "sales", label: "Sales", roles: ["admin", "pharmacist", "cashier"], short: "Sales" },
  { key: "stock", label: "Stock", roles: ["admin", "pharmacist"], short: "Stock" },
  { key: "purchases", label: "Purchases", roles: ["admin", "pharmacist"], short: "Receive" },
  { key: "masters", label: "Catalogue", roles: ["admin", "pharmacist"], short: "Items" },
  { key: "settings", label: "Settings", roles: ["admin"], short: "Admin" },
];

export function canAccess(role: Role, route: string): boolean {
  const item = NAV_ITEMS.find((entry) => entry.key === route);
  if (!item) return false;
  return item.roles.includes(role);
}

export function canReturn(role: Role): boolean {
  return role === "admin" || role === "pharmacist";
}
