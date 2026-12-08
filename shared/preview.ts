/** Default rows shown before "See all". */
export const PREVIEW_LIMIT = 4;

/** Rows to render in a card: the first few, or everything when expanded. */
export function previewed<T>(
  items: readonly T[],
  expanded: boolean,
  limit = PREVIEW_LIMIT
): T[] {
  return expanded ? [...items] : items.slice(0, limit);
}

/** Whether a list is long enough to need a "See all" control. */
export function showsSeeAll(total: number, limit = PREVIEW_LIMIT): boolean {
  return total > limit;
}
