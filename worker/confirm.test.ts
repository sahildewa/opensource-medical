import { describe, expect, it } from "vitest";
import { confirmationAudit, passcodeAllowed } from "./api/confirm";

describe("confirmation method rules", () => {
  it("only tries the manager passcode when the action allows it", () => {
    expect(passcodeAllowed(true, "1234")).toBe(true);
    expect(passcodeAllowed(true, "12345678")).toBe(true);
    expect(passcodeAllowed(false, "1234")).toBe(false);
    expect(passcodeAllowed(true, "123")).toBe(false);
    expect(passcodeAllowed(true, "123456789")).toBe(false);
    expect(passcodeAllowed(true, "12ab")).toBe(false);
    expect(passcodeAllowed(true, "Pharmacy@123")).toBe(false);
  });

  it("audits the method, reason, result and action details", () => {
    const entry = JSON.parse(
      confirmationAudit(
        { method: "passcode", reason: "Expired stock" },
        { noteNo: "DN-20261127-00001", qtyBase: 5 }
      )
    ) as Record<string, unknown>;
    expect(entry).toMatchObject({
      method: "passcode",
      reason: "Expired stock",
      result: "ok",
      noteNo: "DN-20261127-00001",
      qtyBase: 5,
    });
  });
});
