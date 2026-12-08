#!/usr/bin/env node
/**
 * Measures PBKDF2-SHA256 derivation time. Run on the same class of machine as
 * the target deployment to judge the Cloudflare free-plan CPU budget.
 */
const ITERATIONS = Number(process.argv[2] ?? 25_000);
const RUNS = Number(process.argv[3] ?? 7);
const encoder = new TextEncoder();

async function derive(salt) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode("Pharmacy@123"),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: ITERATIONS, hash: "SHA-256" },
    key,
    256
  );
  return bits.byteLength;
}

const salt = crypto.getRandomValues(new Uint8Array(16));
await derive(salt); // warm-up
const times = [];
for (let i = 0; i < RUNS; i++) {
  const start = performance.now();
  await derive(salt);
  times.push(performance.now() - start);
}
times.sort((a, b) => a - b);
const median = times[Math.floor(times.length / 2)];
console.log(
  JSON.stringify(
    {
      algorithm: "PBKDF2-SHA256",
      iterations: ITERATIONS,
      runs: RUNS,
      medianMs: Number(median.toFixed(2)),
      minMs: Number(times[0].toFixed(2)),
      maxMs: Number(times[times.length - 1].toFixed(2)),
      measuredOn: `${process.platform} ${process.arch} node ${process.version}`,
    },
    null,
    2
  )
);
