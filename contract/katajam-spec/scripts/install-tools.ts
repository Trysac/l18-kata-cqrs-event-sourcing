// `make setup` helper: installs the pinned project-local tools (.tools/) and prints them.
import { hurlVersion, installHurl } from "./lib/tools.ts";

const bin = await installHurl();
const version = hurlVersion(bin);
if (!version) {
  console.error(`hurl at ${bin} does not run`);
  process.exit(1);
}
console.log(`hurl: ${bin} (${version})`);
