import { describe, expect, it } from "vitest";
import { saleTypeLabel, validateSaleType } from "./saleType";

describe("sale type rules", () => {
  it("lets a counter bill stay walk-in", () => {
    expect(validateSaleType({ saleType: "counter", hasCustomer: false })).toBeNull();
    expect(saleTypeLabel("counter")).toBe("Counter");
  });

  it("requires a customer with a phone for online orders", () => {
    expect(validateSaleType({ saleType: "online", hasCustomer: false })).toMatchObject({
      field: "customer",
    });
    expect(
      validateSaleType({ saleType: "online", hasCustomer: true, customerPhone: "" })
    ).toMatchObject({ field: "customer" });
    expect(
      validateSaleType({ saleType: "online", hasCustomer: true, customerPhone: "9876543210" })
    ).toBeNull();
  });

  it("requires an address for home delivery", () => {
    expect(
      validateSaleType({
        saleType: "home_delivery",
        hasCustomer: true,
        customerPhone: "9876543210",
      })
    ).toMatchObject({ field: "deliveryAddress" });
    expect(
      validateSaleType({
        saleType: "home_delivery",
        hasCustomer: true,
        customerPhone: "9876543210",
        deliveryAddress: "12 MG Road",
      })
    ).toBeNull();
  });

  it("rejects an unknown sale type", () => {
    expect(validateSaleType({ saleType: "teleport", hasCustomer: true })).toMatchObject({
      field: "saleType",
    });
  });
});
