// Shared helpers of the repository scripts. Tool binaries (Hurl, k6) are installed and resolved by
// the vendored spec's own scripts (`contract/katajam-spec/scripts/lib/tools.ts`); nothing here
// downloads or installs software.
import { resolve } from "node:path";

/** Absolute path of the repository root. */
export const repoRoot = resolve(import.meta.dirname, "..", "..");
