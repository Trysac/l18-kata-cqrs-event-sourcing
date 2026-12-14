// E8: run the Redpanda + Redis integration test against fresh containers and always tear down.
// Cross-platform (make on Windows uses cmd, so no inline env vars or `$$rc`).
import process from "node:process";
import { spawnSync } from "node:child_process";

const compose = ["compose", "-f", "docker-compose.e8.yml"];
const run = (cmd, args, env = {}) =>
  spawnSync(cmd, args, {
    stdio: "inherit",
    env: { ...process.env, ...env },
    shell: process.platform === "win32",
  });

run("docker", [...compose, "down", "-v"]); // fresh topic: the projection dedupes by seq
let rc = run("docker", [...compose, "up", "-d", "--wait", "--wait-timeout", "240"]).status ?? 1;
if (rc === 0) {
  rc =
    run(
      "node",
      ["node_modules/vitest/vitest.mjs", "run", "test/integration/redpanda-redis.test.ts"],
      {
        E8_INTEGRATION: "1",
      },
    ).status ?? 1;
}
run("docker", [...compose, "down", "-v"]);
process.exit(rc);
