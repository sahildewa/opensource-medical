/**
 * The single guarded decrement used by both billing and supplier returns.
 * The WHERE clause makes the "last unit" decision inside SQLite/D1, so two
 * concurrent requests cannot both take it: exactly one update changes a row.
 */
export const DECREMENT_BATCH_SQL =
  "UPDATE batches SET qty_on_hand_base = qty_on_hand_base - ? WHERE id = ? AND qty_on_hand_base >= ?";
