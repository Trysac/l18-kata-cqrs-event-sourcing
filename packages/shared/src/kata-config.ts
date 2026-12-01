// kata.config.json: the pinned spec release and the change scenarios applied so far. Both
// implementations advertise the list in GET /meta and the conformance runner tests exactly it.
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const CHANGE_SCENARIOS = ["CS1", "CS2", "CS3", "CS4", "CS5"] as const;
export type ChangeScenario = (typeof CHANGE_SCENARIOS)[number];

interface KataConfig {
  spec: string;
  specCommit: string;
  changeScenarios?: string[];
}

export function kataConfig(): KataConfig {
  return JSON.parse(
    readFileSync(join(import.meta.dirname, "..", "..", "..", "kata.config.json"), "utf8"),
  ) as KataConfig;
}

/** Applied change scenarios, in CS order; an unknown id is a configuration error. */
export function appliedChangeScenarios(): ChangeScenario[] {
  const listed = kataConfig().changeScenarios ?? [];
  for (const id of listed)
    if (!(CHANGE_SCENARIOS as readonly string[]).includes(id))
      throw new Error(`kata.config.json: unknown change scenario ${id}`);
  return CHANGE_SCENARIOS.filter((id) => listed.includes(id));
}
