import { daysUntil, expiryStatus } from "../../shared/expiry";
import { todayInput } from "./format";

export type ExpiryTone = "danger" | "warn" | "neutral" | "ok";

export function expiryMeta(expiry: string): {
  tone: ExpiryTone;
  label: string;
  days: number;
} {
  const today = todayInput();
  const days = daysUntil(expiry, today);
  const status = expiryStatus(expiry, today);
  if (status === "expired") {
    return { tone: "danger", label: `Expired ${Math.abs(days)}d ago`, days };
  }
  if (status === "critical") {
    return { tone: "warn", label: `${days}d left`, days };
  }
  if (status === "warning") {
    return { tone: "warn", label: `${days}d left`, days };
  }
  return { tone: "ok", label: `${days}d left`, days };
}

export function scheduleLabel(schedule: string): string {
  if (schedule === "H1") return "Schedule H1";
  if (schedule === "H") return "Schedule H";
  if (schedule === "X") return "Schedule X";
  return "";
}
