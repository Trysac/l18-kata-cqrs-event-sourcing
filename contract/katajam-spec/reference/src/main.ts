// Entry point: `node reference/src/main.ts` (KATAJAM_PORT, KATAJAM_TEST_MODE, KATAJAM_CLOCK_FIXED).
import { createOracle, listen } from "./server.ts";

const port = Number(process.env.KATAJAM_PORT ?? 29200);
const testMode = process.env.KATAJAM_TEST_MODE === "true";
const faults = (process.env.KATAJAM_FAULTS ?? "").split(",").filter(Boolean);
const oracle = createOracle({
  testMode,
  clockFixed: process.env.KATAJAM_CLOCK_FIXED ?? null,
  faults,
});
await listen(oracle, port);
console.log(`katajam reference oracle on http://127.0.0.1:${port} (test mode: ${testMode})`);

const stop = () => oracle.server.close(() => process.exit(0));
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
