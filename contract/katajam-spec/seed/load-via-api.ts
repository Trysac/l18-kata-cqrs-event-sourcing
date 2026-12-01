// Loads seed/snapshot/katajam-seed-v1.ndjson into any kata through its public API (test mode)
// and verifies GET /__test__/fingerprint against the snapshot's expected fingerprint.
//   node seed/load-via-api.ts --target http://127.0.0.1:8080
//   node seed/load-via-api.ts --spawn-oracle            (reference oracle in process)
// Every rejected record (forbidden AI, self-votes) must fail with the documented status/code.
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { SNAPSHOT } from "./generate-paths.ts";

interface Rec {
  kind: string;
  [k: string]: unknown;
}

export async function loadSeed(
  base: string,
  log = console.log,
): Promise<{ ok: boolean; requests: number; ms: number }> {
  const lines = readFileSync(SNAPSHOT, "utf8").trim().split("\n");
  const records = lines.map((l) => JSON.parse(l) as Rec);
  const meta = records[0]!;
  const users = new Map<string, { token: string; id: string }>();
  const jams = new Map<string, string>();
  const teams = new Map<string, string>();
  const subs = new Map<string, string>();
  let requests = 0;
  let clock = "";
  const started = Date.now();
  const failures: string[] = [];

  const call = async (method: string, path: string, body?: unknown, token?: string) => {
    requests++;
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    try {
      return {
        status: res.status,
        body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
      };
    } catch {
      throw new Error(
        `${method} ${path}: HTTP ${res.status} with a non-JSON body: ${text.slice(0, 120)}`,
      );
    }
  };
  const expectOk = (what: string, status: number, ok: number[], body: unknown) => {
    if (!ok.includes(status))
      failures.push(`${what}: HTTP ${status} ${JSON.stringify(body).slice(0, 200)}`);
  };
  const setClock = async (at: unknown) => {
    if (typeof at !== "string" || at === clock) return;
    const r = await call("POST", "/__test__/clock", { now: at });
    expectOk(`clock ${at}`, r.status, [200], r.body);
    clock = at;
  };
  const tok = (ref: unknown) => users.get(ref as string)!.token;

  const reset = await call("POST", "/__test__/reset");
  if (reset.status !== 204)
    throw new Error(`target is not in test mode (reset returned ${reset.status})`);

  for (const r of records.slice(1)) {
    await setClock(r.at);
    switch (r.kind) {
      case "user": {
        const res = await call("POST", "/api/v1/auth/demo-token", {
          role: r.role,
          handle: r.handle,
          ...(r.judgeType ? { judgeType: r.judgeType } : {}),
        });
        expectOk(`user ${r.ref}`, res.status, [200], res.body);
        const user = res.body.user as { id: string };
        users.set(r.ref as string, { token: res.body.accessToken as string, id: user.id });
        break;
      }
      case "jam": {
        const res = await call("POST", "/api/v1/jams", r.body, tok(r.organizer));
        expectOk(`jam ${r.ref}`, res.status, [201], res.body);
        jams.set(r.ref as string, (r.body as { slug: string }).slug);
        break;
      }
      case "transition": {
        const jam = records.find((x) => x.kind === "jam" && x.ref === r.jam)!;
        const res = await call(
          "POST",
          `/api/v1/jams/${jams.get(r.jam as string)}/phase-transitions`,
          { to: r.to },
          tok(jam.organizer),
        );
        expectOk(`transition ${r.jam} -> ${r.to}`, res.status, [200], res.body);
        break;
      }
      case "team": {
        const res = await call(
          "POST",
          `/api/v1/jams/${jams.get(r.jam as string)}/teams`,
          { name: r.name },
          tok(r.captain),
        );
        expectOk(`team ${r.ref}`, res.status, [201], res.body);
        const id = res.body.id as string;
        teams.set(r.ref as string, id);
        for (const m of r.members as string[]) {
          const j = await call(
            "POST",
            `/api/v1/teams/${id}/members`,
            { participantId: users.get(m)!.id },
            tok(m),
          );
          expectOk(`member ${m} of ${r.ref}`, j.status, [200], j.body);
        }
        break;
      }
      case "submission": {
        const path = `/api/v1/jams/${jams.get(r.jam as string)}/teams/${teams.get(r.team as string)}/submission`;
        const res = await call("PUT", path, r.body, tok(r.by));
        if (r.expect === "accepted") {
          expectOk(`submission ${r.ref}`, res.status, [201], res.body);
          subs.set(r.ref as string, res.body.id as string);
          if (res.body.late !== r.late)
            failures.push(
              `submission ${r.ref}: late ${String(res.body.late)}, expected ${String(r.late)}`,
            );
        } else if (res.status !== r.expectStatus || res.body.code !== r.expectCode) {
          failures.push(
            `submission ${r.ref}: expected ${String(r.expectStatus)} ${String(r.expectCode)}, got ${res.status} ${String(res.body.code)}`,
          );
        }
        break;
      }
      case "rating": {
        const res = await call(
          "PUT",
          `/api/v1/submissions/${subs.get(r.submission as string)}/ratings/me`,
          { scores: r.scores },
          tok(r.rater),
        );
        if (r.expect === "accepted") expectOk(`rating ${r.ref}`, res.status, [201], res.body);
        else if (res.status !== r.expectStatus || res.body.code !== r.expectCode) {
          failures.push(
            `rating ${r.ref}: expected ${String(r.expectStatus)} ${String(r.expectCode)}, got ${res.status} ${String(res.body.code)}`,
          );
        }
        break;
      }
      case "clock":
        break;
      default:
        failures.push(`unknown record kind ${r.kind}`);
    }
    if (failures.length > 20) break;
  }

  // the leaderboard read publishes lazily-evaluated results in katas that compute on read
  for (const slug of jams.values()) await call("GET", `/api/v1/jams/${slug}/leaderboard`);
  const fp = await call("GET", "/__test__/fingerprint");
  const expected = meta.expectedFingerprint as Record<string, Record<string, unknown>>;
  for (const group of ["counts", "checksums"] as const) {
    for (const [k, v] of Object.entries(expected[group]!)) {
      const got = (fp.body[group] as Record<string, unknown> | undefined)?.[k];
      if (got !== v)
        failures.push(`fingerprint ${group}.${k}: expected ${String(v)}, got ${String(got)}`);
    }
  }
  const ms = Date.now() - started;
  for (const f of failures) log(`  FAIL ${f}`);
  log(
    `seed load: ${records.length} records, ${requests} requests in ${ms} ms, ${failures.length} failures`,
  );
  return { ok: failures.length === 0, requests, ms };
}

if (import.meta.main) {
  // parsed only when run as a script, so importing loadSeed never reads the importer's argv (M3)
  const { values } = parseArgs({
    options: { target: { type: "string" }, "spawn-oracle": { type: "boolean", default: false } },
  });
  let base = values.target;
  let stop: (() => void) | undefined;
  if (!base) {
    if (!values["spawn-oracle"]) {
      console.error("usage: load-via-api.ts --target <url> | --spawn-oracle");
      process.exit(2);
    }
    const { createOracle, listen } = await import("../reference/src/server.ts");
    const o = createOracle({ testMode: true });
    await listen(o, 29204);
    base = "http://127.0.0.1:29204";
    stop = () => {
      o.server.closeAllConnections();
      o.server.close();
    };
  }
  const { ok } = await loadSeed(base);
  stop?.();
  process.exit(ok ? 0 : 1);
}
