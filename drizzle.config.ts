import { defineConfig } from "drizzle-kit";

export default defineConfig({
  dialect: "sqlite",
  schema: "./worker/schema.ts",
  out: "./drizzle",
  verbose: true,
  strict: true,
});
