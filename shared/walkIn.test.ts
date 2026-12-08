import { describe, expect, it } from "vitest";
import {
  saleCustomerSnapshot,
  walkInPhoneDigits,
  walkInProblem,
  walkInText,
} from "./walkIn";

describe("walk-in name and phone", () => {
  it("keeps a typed name and no phone", () => {
    expect(
      saleCustomerSnapshot({ customer: null, walkInName: "  Ravi Kumar ", walkInPhone: "" })
    ).toEqual({ name: "Ravi Kumar", phone: null });
  });

  it("keeps a typed phone and no name", () => {
    expect(
      saleCustomerSnapshot({ customer: null, walkInName: "   ", walkInPhone: "98765 43210" })
    ).toEqual({ name: null, phone: "98765 43210" });
  });

  it("stays blank when nothing was typed, so the bill prints Walk-in", () => {
    expect(saleCustomerSnapshot({ customer: null })).toEqual({ name: null, phone: null });
    expect(
      saleCustomerSnapshot({ customer: null, walkInName: "", walkInPhone: "" })
    ).toEqual({ name: null, phone: null });
  });

  it("prefers a saved customer and ignores anything typed", () => {
    expect(
      saleCustomerSnapshot({
        customer: { name: "Sunita Rao", phone: "9820011223" },
        walkInName: "Someone Else",
        walkInPhone: "9000000000",
      })
    ).toEqual({ name: "Sunita Rao", phone: "9820011223" });
  });

  it("only ever yields a name and phone, never a customer id", () => {
    const snapshot = saleCustomerSnapshot({
      customer: null,
      walkInName: "Ravi",
      walkInPhone: "9876543210",
    });
    expect(Object.keys(snapshot).sort()).toEqual(["name", "phone"]);
  });

  it("trims text and treats whitespace as empty", () => {
    expect(walkInText("  Anita  ")).toBe("Anita");
    expect(walkInText("   ")).toBeNull();
    expect(walkInText(null)).toBeNull();
  });

  it("counts digits only", () => {
    expect(walkInPhoneDigits("+91 98765 43210")).toBe(12);
    expect(walkInPhoneDigits("")).toBe(0);
  });
});

describe("walk-in validation", () => {
  it("accepts blank fields", () => {
    expect(walkInProblem(undefined, undefined)).toBeNull();
    expect(walkInProblem("", "")).toBeNull();
    expect(walkInProblem("   ", "  ")).toBeNull();
  });

  it("accepts a name up to 80 characters", () => {
    expect(walkInProblem("a".repeat(80), "")).toBeNull();
    expect(walkInProblem("a".repeat(81), "")).toEqual({
      field: "walkInName",
      message: "Customer name must be 80 characters or fewer.",
    });
  });

  it("accepts digits, spaces and a plus in the phone", () => {
    expect(walkInProblem("", "+91 98765 43210")).toBeNull();
    expect(walkInProblem("", "9876543")).toBeNull();
    expect(walkInProblem("", "123456789012345")).toBeNull();
  });

  it("rejects letters and punctuation in the phone", () => {
    expect(walkInProblem("", "98765-43210")?.field).toBe("walkInPhone");
    expect(walkInProblem("", "98765abc210")?.field).toBe("walkInPhone");
  });

  it("requires 7 to 15 digits when a phone is entered", () => {
    expect(walkInProblem("", "123456")).toEqual({
      field: "walkInPhone",
      message: "Enter a phone number with 7 to 15 digits.",
    });
    expect(walkInProblem("", "1234567890123456")).toEqual({
      field: "walkInPhone",
      message: "Enter a phone number with 7 to 15 digits.",
    });
  });

  it("rejects non-text values", () => {
    expect(walkInProblem(42, "")?.field).toBe("walkInName");
    expect(walkInProblem("", 42)?.field).toBe("walkInPhone");
  });
});
