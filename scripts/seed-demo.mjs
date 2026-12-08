#!/usr/bin/env node
/**
 * Cross-platform local demo seeder.
 * Generates a temporary SQL file with PBKDF2 hashes for the demo accounts and
 * applies it to the local D1 database through Wrangler.
 *
 * Demo credentials (LOCAL ONLY):
 *   admin@medistore.local / Pharmacy@123
 *   pharmacist@medistore.local / Pharmacy@123
 *   cashier@medistore.local / Pharmacy@123
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "seeds", "demo.sql");
const generated = join(root, "seeds", "demo.generated.sql");

const PASSWORD = "Pharmacy@123";
const ITERATIONS = 25_000;
const encoder = new TextEncoder();

function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hashPassword(password, iterations) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    key,
    256
  );
  return `pbkdf2$sha256$${iterations}$${b64url(salt)}$${b64url(new Uint8Array(bits))}`;
}

const hash = await hashPassword(PASSWORD, ITERATIONS);
const sql = readFileSync(source, "utf8").replaceAll("__PASSWORD_HASH__", hash);
mkdirSync(dirname(generated), { recursive: true });
writeFileSync(generated, sql, "utf8");

console.log("Seeding local D1 database with demo data...");
console.log(`Demo password for all seeded accounts: ${PASSWORD}`);
const command = process.platform === "win32" ? "npx.cmd" : "npx";
const result = spawnSync(
  command,
  ["wrangler", "d1", "execute", "DB", "--local", "--file", generated],
  { stdio: "inherit", cwd: root, shell: process.platform === "win32" }
);

if (result.status !== 0) {
  console.error("Seed failed. Run `npm run db:migrate:local` first.");
  process.exit(result.status ?? 1);
}
console.log("Demo seed applied.");
