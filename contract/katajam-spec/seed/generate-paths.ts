// Paths shared by the seed generator and loaders (kept apart so importing them has no side effects).
import { join } from "node:path";

export const SNAPSHOT = join(import.meta.dirname, "snapshot", "katajam-seed-v1.ndjson");
