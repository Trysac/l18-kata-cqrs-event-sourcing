// evidence/change/csN.json carries extra measurement fields (branchFiles, preLanded) that the
// kata-metrics.v1 `r2.change[]` item forbids (additionalProperties: false). The release copies only
// the fields below, in this order.
export const CHANGE_ITEM_KEYS = [
  "scenario",
  "filesTouched",
  "linesAdded",
  "linesDeleted",
  "testsBroken",
  "contextsTouched",
  "ciMinutes",
  "factory",
] as const;

export type ChangeItem = Record<(typeof CHANGE_ITEM_KEYS)[number], unknown>;

/** The kata-metrics.v1 `r2.change[]` item of one evidence file; absent optional keys stay absent. */
export function changeItem(evidence: Record<string, unknown>): Partial<ChangeItem> {
  const item: Partial<ChangeItem> = {};
  for (const k of CHANGE_ITEM_KEYS) if (evidence[k] !== undefined) item[k] = evidence[k];
  return item;
}
