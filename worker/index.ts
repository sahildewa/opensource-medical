import app from "./app";
import { AuthGuardDO } from "./auth";
import type { Env } from "./env";
import { todayInShop } from "./api/helpers";
import { STOCK_BUCKETS_SQL } from "../shared/lowStock";

export { AuthGuardDO };

export default {
  fetch: app.fetch,
  async scheduled(_controller: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(
      (async () => {
        const today = todayInShop();
        const buckets = await env.DB.prepare(STOCK_BUCKETS_SQL)
          .bind(today)
          .first<{
            out_count: number | null;
            below_count: number | null;
            not_set_count: number | null;
          }>();
        // Same attention total the dashboard tile shows: out of stock,
        // below level and without a level.
        const attention =
          (buckets?.out_count ?? 0) +
          (buckets?.below_count ?? 0) +
          (buckets?.not_set_count ?? 0);

        await env.DB.batch([
          env.DB.prepare(
            `INSERT INTO settings (key, value) VALUES ('last_cron_run', ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value`
          ).bind(new Date().toISOString()),
          env.DB.prepare(
            `INSERT INTO settings (key, value) VALUES ('low_stock_count', ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value`
          ).bind(String(attention)),
        ]);
      })()
    );
  },
} satisfies ExportedHandler<Env>;
