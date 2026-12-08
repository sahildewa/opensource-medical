import { describe, expect, it } from "vitest";
import { can, hashPassword, hashPin, verifyPassword } from "./auth";

describe("password hashing", () => {
  it("stores an algorithm, iteration count, salt and hash", async () => {
    const hash = await hashPassword("correct horse battery", 2_000);
    expect(hash).toMatch(/^pbkdf2\$sha256\$2000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(hash).not.toContain("correct horse battery");
  });

  it("verifies the correct password and rejects a wrong one", async () => {
    const hash = await hashPassword("Pharmacy@123", 2_000);
    expect(await verifyPassword("Pharmacy@123", hash)).toBe(true);
    expect(await verifyPassword("pharmacy@123", hash)).toBe(false);
    expect(await verifyPassword("", hash)).toBe(false);
  });

  it("uses a different salt every time", async () => {
    const [a, b] = await Promise.all([
      hashPassword("same-password-1", 2_000),
      hashPassword("same-password-1", 2_000),
    ]);
    expect(a).not.toBe(b);
    expect(await verifyPassword("same-password-1", a)).toBe(true);
    expect(await verifyPassword("same-password-1", b)).toBe(true);
  });

  it("rejects malformed stored hashes instead of throwing", async () => {
    expect(await verifyPassword("x", "not-a-hash")).toBe(false);
    expect(await verifyPassword("x", "pbkdf2$sha256$abc$zzz$zzz")).toBe(false);
  });

  it("requires a reasonable password length", async () => {
    await expect(hashPassword("short", 2_000)).rejects.toThrow();
  });

  it("hashes a 4 to 8 digit manager passcode with a salt", async () => {
    const hash = await hashPin("1234", 2_000);
    expect(hash).toMatch(/^pbkdf2\$sha256\$2000\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$/);
    expect(hash).not.toContain("1234");
    expect(await verifyPassword("1234", hash)).toBe(true);
    expect(await verifyPassword("4321", hash)).toBe(false);
  });

  it("rejects a passcode that is not 4 to 8 digits", async () => {
    await expect(hashPin("12", 2_000)).rejects.toThrow();
    await expect(hashPin("123456789", 2_000)).rejects.toThrow();
    await expect(hashPin("12ab", 2_000)).rejects.toThrow();
  });
});

describe("permission matrix", () => {
  it("gives admin every permission", () => {
    expect(can("admin", "users")).toBe(true);
    expect(can("admin", "settings")).toBe(true);
    expect(can("admin", "sales")).toBe(true);
  });

  it("lets pharmacists buy, sell, return and manage masters", () => {
    expect(can("pharmacist", "purchases")).toBe(true);
    expect(can("pharmacist", "sales")).toBe(true);
    expect(can("pharmacist", "sales_return")).toBe(true);
    expect(can("pharmacist", "masters")).toBe(true);
    expect(can("pharmacist", "users")).toBe(false);
  });

  it("confines cashiers to billing and dashboard", () => {
    expect(can("cashier", "sales")).toBe(true);
    expect(can("cashier", "dashboard")).toBe(true);
    expect(can("cashier", "purchases")).toBe(false);
    expect(can("cashier", "stock")).toBe(false);
    expect(can("cashier", "masters")).toBe(false);
  });
});
