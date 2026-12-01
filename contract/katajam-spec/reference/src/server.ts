// HTTP adapter of the reference oracle (node:http, no framework). Validates every request body
// against the same JSON Schemas the contract publishes, so the oracle cannot drift from them.
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { TokenIssuer } from "./auth.ts";
import { Clock, DEFAULT_TEST_CLOCK, iso, parseInstant } from "./clock.ts";
import {
  KataJam,
  type CreateJamBody,
  type Phase,
  type PutSubmissionBody,
  type User,
} from "./domain.ts";
import { invalid, Problem, problemBody } from "./problems.ts";
import { createAjv, SCHEMA_BASE } from "../../scripts/lib/schemas.ts";

export const SPEC_VERSION = "1.0.0";

export interface OracleOptions {
  testMode: boolean;
  clockFixed?: string | null;
  /** Seeded faults (ignored unless testMode). See docs/spec/suite-mutation.md. */
  faults?: string[];
}

export const KNOWN_FAULTS = [
  "theme-leak",
  "phase-skip",
  "no-grace",
  "judge-weight-flat",
  "self-rating",
  "no-conflict-check",
  "no-bayes",
  "idempotency-off",
  "no-team-limit",
  "ai-policy-ignored",
  "results-on-read",
  "pseudonym-leak",
] as const;

interface Req {
  method: string;
  path: string;
  query: URLSearchParams;
  params: Record<string, string>;
  body: unknown;
  user: User | null;
  ctx: { traceparent?: string };
}

interface Res {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

type Handler = (r: Req) => Res;

interface Route {
  method: string;
  pattern: RegExp;
  keys: string[];
  template: string;
  schema?: string;
  auth: boolean;
  test?: boolean;
  handler: Handler;
}

const MAX_BODY = 256 * 1024;
const IDEMPOTENCY_TTL_MS = 24 * 3600_000;

export function createOracle(opts: OracleOptions) {
  const clock = new Clock(opts.testMode ? (opts.clockFixed ?? DEFAULT_TEST_CLOCK) : null);
  const faults: ReadonlySet<string> = new Set(opts.testMode ? (opts.faults ?? []) : []);
  for (const f of faults) {
    if (!(KNOWN_FAULTS as readonly string[]).includes(f)) throw new Error(`unknown fault ${f}`);
  }
  let app = new KataJam(clock, faults);
  let issuer = new TokenIssuer();
  const ajv = createAjv();
  const cursorKey = randomBytes(32);
  const idempotency = new Map<string, { hash: string; res: Res; at: number }>();
  const metrics = new Map<string, number>();
  const IDEMPOTENCY_MAX = 10_000;
  /** Stores an idempotent response; expired entries are swept and the map is bounded (review L3). */
  const remember = (scope: string, entry: { hash: string; res: Res; at: number }) => {
    if (idempotency.size >= IDEMPOTENCY_MAX) {
      const now = Date.now();
      for (const [k, v] of idempotency) if (now - v.at >= IDEMPOTENCY_TTL_MS) idempotency.delete(k);
      while (idempotency.size >= IDEMPOTENCY_MAX)
        idempotency.delete(idempotency.keys().next().value!);
    }
    idempotency.set(scope, entry);
  };
  const routes: Route[] = [];

  const route = (
    method: string,
    template: string,
    handler: Handler,
    o: { schema?: string; auth?: boolean; test?: boolean } = {},
  ) => {
    const keys: string[] = [];
    const pattern = new RegExp(
      "^" +
        template.replace(/[.]/g, "\\.").replace(/\{(\w+)\}/g, (_m, k: string) => {
          keys.push(k);
          return "([^/]+)";
        }) +
        "$",
    );
    routes.push({ method, pattern, keys, template, auth: o.auth ?? false, handler, ...o });
  };

  const actor = (r: Req): User => {
    if (!r.user) throw new Problem(401, "unauthorized", "a valid Bearer token is required");
    return r.user;
  };

  // ---------------------------------------------------------------- cursors (signed, opaque)
  const encodeCursor = (key: number | null, list: string): string | null => {
    if (key === null) return null;
    const payload = Buffer.from(JSON.stringify({ k: key, l: list })).toString("base64url");
    const mac = createHmac("sha256", cursorKey).update(payload).digest("base64url").slice(0, 16);
    return `${payload}.${mac}`;
  };
  const decodeCursor = (q: URLSearchParams, list: string): number | null => {
    const c = q.get("cursor");
    if (c === null) return null;
    const [payload, mac] = c.split(".");
    const bad = new Problem(
      400,
      "invalid-cursor",
      "the cursor is malformed or was not issued by this server",
    );
    if (!payload || !mac) throw bad;
    const expected = createHmac("sha256", cursorKey)
      .update(payload)
      .digest("base64url")
      .slice(0, 16);
    if (
      expected.length !== mac.length ||
      !timingSafeEqual(Buffer.from(expected), Buffer.from(mac))
    ) {
      throw bad;
    }
    try {
      const { k, l } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
        k: unknown;
        l: unknown;
      };
      if (typeof k !== "number" || l !== list) throw bad;
      return k;
    } catch {
      throw bad;
    }
  };
  const limitOf = (q: URLSearchParams): number => {
    const raw = q.get("limit");
    if (raw === null) return 20;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 100)
      throw invalid("/limit", "limit must be an integer 1..100");
    return n;
  };

  // ---------------------------------------------------------------- operations
  route("GET", "/healthz", () => ({ status: 200, body: { status: "ok" } }));
  route("GET", "/readyz", () => ({ status: 200, body: { status: "ready" } }));
  route("GET", "/.well-known/jwks.json", () => ({ status: 200, body: issuer.jwks() }));
  route("GET", "/api/v1/meta", () => ({
    status: 200,
    body: {
      kata: "katajam-reference-oracle",
      architecture: "reference",
      specVersion: SPEC_VERSION,
      changeScenarios: ["CS1", "CS2", "CS3", "CS4", "CS5"],
      consistency: "strong",
      stack: { runtime: `node ${process.version}`, http: "node:http", storage: "in-memory" },
    },
  }));

  // ---------------------------------------------------------------- auth
  route(
    "POST",
    "/api/v1/auth/demo-token",
    (r) => {
      const b = r.body as {
        role: "organizer" | "participant" | "judge";
        handle: string;
        judgeType?: "staff" | "guest";
      };
      const u = app.demoUser(b.role, b.handle, b.judgeType);
      return {
        status: 200,
        body: {
          accessToken: issuer.issue(u.id, u.role, u.handle),
          tokenType: "Bearer",
          expiresIn: 3600,
          user: app.userResponse(u),
        },
      };
    },
    { schema: "auth.schema.json#/$defs/DemoTokenRequest" },
  );

  // ---------------------------------------------------------------- jams
  route(
    "POST",
    "/api/v1/jams",
    (r) => {
      const jam = app.createJam(actor(r), r.body as CreateJamBody, r.ctx);
      return { status: 201, body: jam, headers: { location: `/api/v1/jams/${jam.slug}` } };
    },
    { schema: "jam-requests.schema.json#/$defs/CreateJam", auth: true },
  );
  route("GET", "/api/v1/jams", (r) => {
    const page = app.listJams(r.user, limitOf(r.query), decodeCursor(r.query, "jams"), r.ctx);
    return {
      status: 200,
      body: { data: page.data, nextCursor: encodeCursor(page.lastKey, "jams") },
    };
  });
  route("GET", "/api/v1/jams/{slug}", (r) => ({
    status: 200,
    body: app.getJam(r.params.slug!, r.user, r.ctx),
  }));
  route(
    "POST",
    "/api/v1/jams/{slug}/phase-transitions",
    (r) => ({
      status: 200,
      body: app.transition(actor(r), r.params.slug!, (r.body as { to: Phase }).to, r.ctx),
    }),
    { schema: "jam-requests.schema.json#/$defs/PhaseTransition", auth: true },
  );
  route(
    "POST",
    "/api/v1/jams/{slug}/deadline-extensions",
    (r) => {
      const b = r.body as { extendBy: Record<string, number>; reason: string };
      return {
        status: 200,
        body: app.extendDeadline(actor(r), r.params.slug!, b.extendBy, b.reason, r.ctx),
      };
    },
    { schema: "jam-requests.schema.json#/$defs/DeadlineExtension", auth: true },
  );
  route(
    "POST",
    "/api/v1/jams/{slug}/webhooks",
    (r) => {
      const w = app.createWebhook(
        actor(r),
        r.params.slug!,
        r.body as { url: string; eventTypes: string[] },
        r.ctx,
      );
      return {
        status: 201,
        body: w,
        headers: { location: `/api/v1/jams/${w.jamSlug}/webhooks/${w.id}` },
      };
    },
    { schema: "webhook.schema.json#/$defs/CreateWebhook", auth: true },
  );

  // ---------------------------------------------------------------- teams
  route(
    "POST",
    "/api/v1/jams/{slug}/teams",
    (r) => {
      const t = app.createTeam(actor(r), r.params.slug!, (r.body as { name: string }).name, r.ctx);
      return { status: 201, body: t, headers: { location: `/api/v1/teams/${t.id}` } };
    },
    { schema: "team.schema.json#/$defs/CreateTeam", auth: true },
  );
  route("GET", "/api/v1/teams/{teamId}", (r) => ({
    status: 200,
    body: app.getTeam(r.params.teamId!),
  }));
  route(
    "POST",
    "/api/v1/teams/{teamId}/members",
    (r) => ({
      status: 200,
      body: app.addMember(
        actor(r),
        r.params.teamId!,
        (r.body as { participantId: string }).participantId,
        r.ctx,
      ),
    }),
    { schema: "team.schema.json#/$defs/AddMember", auth: true },
  );
  route(
    "DELETE",
    "/api/v1/teams/{teamId}/members/{participantId}",
    (r) => {
      app.removeMember(actor(r), r.params.teamId!, r.params.participantId!, r.ctx);
      return { status: 204 };
    },
    { auth: true },
  );

  // ---------------------------------------------------------------- submissions
  route(
    "PUT",
    "/api/v1/jams/{slug}/teams/{teamId}/submission",
    (r) => {
      const { created, submission } = app.putSubmission(
        actor(r),
        r.params.slug!,
        r.params.teamId!,
        r.body as PutSubmissionBody,
        r.ctx,
      );
      return created
        ? {
            status: 201,
            body: submission,
            headers: { location: `/api/v1/submissions/${submission.id}` },
          }
        : { status: 200, body: submission };
    },
    { schema: "submission.schema.json#/$defs/PutSubmission", auth: true },
  );
  route("GET", "/api/v1/submissions/{submissionId}", (r) => ({
    status: 200,
    body: app.getSubmission(r.params.submissionId!, r.ctx),
  }));
  route("GET", "/api/v1/jams/{slug}/submissions", (r) => {
    const page = app.listSubmissions(
      r.params.slug!,
      limitOf(r.query),
      decodeCursor(r.query, `submissions:${r.params.slug!}`),
      r.ctx,
    );
    return {
      status: 200,
      body: {
        data: page.data,
        nextCursor: encodeCursor(page.lastKey, `submissions:${r.params.slug!}`),
      },
    };
  });

  // ---------------------------------------------------------------- evaluation
  route("GET", "/api/v1/submissions/{submissionId}/ratings/me", (r) => ({
    status: 200,
    body: app.getRating(actor(r), r.params.submissionId!),
  }));
  route(
    "PUT",
    "/api/v1/submissions/{submissionId}/ratings/me",
    (r) => {
      const { created, rating } = app.putRating(
        actor(r),
        r.params.submissionId!,
        (r.body as { scores: Record<string, number> }).scores,
        r.ctx,
      );
      return { status: created ? 201 : 200, body: rating };
    },
    { schema: "rating.schema.json#/$defs/PutRating", auth: true },
  );
  route(
    "DELETE",
    "/api/v1/submissions/{submissionId}/ratings/me",
    (r) => {
      app.withdrawRating(actor(r), r.params.submissionId!, r.ctx);
      return { status: 204 };
    },
    { auth: true },
  );
  route(
    "POST",
    "/api/v1/conflicts",
    (r) => {
      const b = r.body as { submissionId: string; reason?: string };
      return { status: 201, body: app.declareConflict(actor(r), b.submissionId, b.reason, r.ctx) };
    },
    { schema: "rating.schema.json#/$defs/DeclareConflict", auth: true },
  );

  // ---------------------------------------------------------------- results, participants
  route("GET", "/api/v1/jams/{slug}/leaderboard", (r) => ({
    status: 200,
    body: app.leaderboard(r.params.slug!, r.ctx),
  }));
  route("GET", "/api/v1/participants/{participantId}", (r) => ({
    status: 200,
    body: app.getParticipant(r.params.participantId!),
  }));
  route(
    "DELETE",
    "/api/v1/participants/{participantId}",
    (r) => {
      app.deleteParticipant(actor(r), r.params.participantId!, r.ctx);
      return { status: 204 };
    },
    { auth: true },
  );

  // ---------------------------------------------------------------- test mode
  route(
    "POST",
    "/__test__/reset",
    () => {
      clock.reset();
      app = new KataJam(clock, faults);
      issuer = new TokenIssuer();
      idempotency.clear();
      return { status: 204 };
    },
    { test: true },
  );
  route("GET", "/__test__/clock", () => ({ status: 200, body: { now: iso(clock.now()) } }), {
    test: true,
  });
  route(
    "POST",
    "/__test__/clock",
    (r) => {
      const b = (r.body ?? {}) as { now?: unknown; advance?: unknown };
      if (typeof b.now === "string" && parseInstant(b.now)) clock.set(b.now);
      else if (typeof b.advance === "string") {
        try {
          clock.advance(b.advance);
        } catch {
          throw invalid(
            "/advance",
            "advance must be a non-negative ISO 8601 duration (D, H, M, S)",
          );
        }
      } else throw invalid("", "body must be {now: <instant>} or {advance: <duration>}");
      return { status: 200, body: { now: iso(clock.now()) } };
    },
    { test: true },
  );
  route(
    "GET",
    "/__test__/events",
    (r) => {
      const after = Number(r.query.get("after") ?? "0");
      return { status: 200, body: { data: app.events.after(Number.isFinite(after) ? after : 0) } };
    },
    { test: true },
  );
  route("GET", "/__test__/fingerprint", () => ({ status: 200, body: app.fingerprint() }), {
    test: true,
  });
  route(
    "GET",
    "/__test__/webhook-deliveries",
    () => ({ status: 200, body: { data: app.events.deliveries } }),
    {
      test: true,
    },
  );

  // ---------------------------------------------------------------- dispatch
  const validateBody = (schema: string, body: unknown): void => {
    const fn = ajv.getSchema(SCHEMA_BASE + schema)!;
    if (fn(body)) return;
    const errors = (fn.errors ?? []).map((e) => {
      const extra =
        e.keyword === "required"
          ? `/${(e.params as { missingProperty: string }).missingProperty}`
          : e.keyword === "additionalProperties"
            ? `/${(e.params as { additionalProperty: string }).additionalProperty}`
            : "";
      return { pointer: `${e.instancePath}${extra}`, detail: e.message ?? "invalid" };
    });
    throw new Problem(
      400,
      "validation-failed",
      "the request body does not match the schema",
      errors,
    );
  };

  const handle = (
    method: string,
    url: URL,
    headers: IncomingMessage["headers"],
    raw: string,
  ): Res => {
    const path = url.pathname;
    const matches = routes.filter((rt) => rt.pattern.test(path) && (!rt.test || opts.testMode));
    const rt = matches.find((m) => m.method === method);
    if (!rt) {
      if (matches.length)
        throw new Problem(404, "not-found", `method ${method} is not supported on ${path}`);
      throw new Problem(404, "not-found", `no route for ${path}`);
    }
    const m = rt.pattern.exec(path)!;
    let params: Record<string, string>;
    try {
      params = Object.fromEntries(rt.keys.map((k, i) => [k, decodeURIComponent(m[i + 1]!)]));
    } catch {
      throw invalid("", "the path has a malformed percent-encoding");
    }
    let user: User | null = null;
    const authz = headers.authorization;
    if (authz) {
      const token = /^Bearer (.+)$/i.exec(authz)?.[1];
      const claims = token ? issuer.verify(token) : null;
      user = claims ? app.activeUser(claims.sub) : null;
      if (!user && rt.auth) {
        throw new Problem(
          401,
          "unauthorized",
          "the Bearer token is invalid or expired",
          undefined,
          {
            "www-authenticate": 'Bearer error="invalid_token"',
          },
        );
      }
    }
    if (rt.auth && !user) {
      throw new Problem(401, "unauthorized", "a valid Bearer token is required", undefined, {
        "www-authenticate": "Bearer",
      });
    }
    let body: unknown = undefined;
    if (rt.schema || (rt.test && method === "POST" && raw.length)) {
      const ct = headers["content-type"] ?? "";
      if (!/^application\/(.+\+)?json\b/i.test(ct)) {
        throw new Problem(415, "unsupported-media-type", "the body must be application/json");
      }
      try {
        body = JSON.parse(raw);
      } catch {
        throw invalid("", "the body is not valid JSON");
      }
      if (rt.schema) validateBody(rt.schema, body);
    }
    const traceparent = typeof headers.traceparent === "string" ? headers.traceparent : undefined;
    const req: Req = {
      method,
      path,
      query: url.searchParams,
      params,
      body,
      user,
      ctx:
        traceparent && /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/.test(traceparent)
          ? { traceparent }
          : {},
    };

    // I10: idempotency for effectful requests
    const idemKey = headers["idempotency-key"];
    if (typeof idemKey === "string" && method !== "GET" && !rt.test) {
      if (!/^[\x21-\x7E]{1,128}$/.test(idemKey))
        throw invalid("/Idempotency-Key", "1-128 visible ASCII characters");
      const scope = `${user?.id ?? "anonymous"}|${method}|${path}|${idemKey}`;
      const hash = createHash("sha256").update(raw).digest("hex");
      const hit = idempotency.get(scope);
      if (hit && !faults.has("idempotency-off") && Date.now() - hit.at < IDEMPOTENCY_TTL_MS) {
        if (hit.hash !== hash) {
          throw new Problem(
            422,
            "idempotency-mismatch",
            "this Idempotency-Key was used with a different body",
          );
        }
        return { ...hit.res, headers: { ...hit.res.headers, "idempotency-replayed": "true" } };
      }
      try {
        const res = rt.handler(req);
        remember(scope, { hash, res, at: Date.now() });
        return res;
      } catch (e) {
        if (e instanceof Problem && e.status < 500) {
          const res = problemRes(e, path);
          remember(scope, { hash, res, at: Date.now() });
        }
        throw e;
      }
    }
    return rt.handler(req);
  };

  const problemRes = (p: Problem, instance: string): Res => ({
    status: p.status,
    body: problemBody(p, instance),
    headers: { "content-type": "application/problem+json", ...p.headers },
  });

  const count = (method: string, template: string, status: number) => {
    const k = `method="${method}",route="${template}",status="${status}"`;
    metrics.set(k, (metrics.get(k) ?? 0) + 1);
  };

  const metricsText = () =>
    [
      "# HELP katajam_build_info Build and spec information.",
      "# TYPE katajam_build_info gauge",
      `katajam_build_info{kata="katajam-reference-oracle",spec_version="${SPEC_VERSION}",architecture="reference"} 1`,
      "# HELP http_server_requests_total HTTP requests served.",
      "# TYPE http_server_requests_total counter",
      ...[...metrics.entries()].map(([k, v]) => `http_server_requests_total{${k}} ${v}`),
      "",
    ].join("\n");

  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let aborted = false;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size <= MAX_BODY) chunks.push(c);
      else if (!aborted) {
        // stop reading an oversized body instead of draining it (security review L3)
        aborted = true;
        const url = new URL(req.url ?? "/", "http://localhost");
        const out = problemRes(invalid("", `the body exceeds ${MAX_BODY} bytes`), url.pathname);
        res.writeHead(out.status, { ...out.headers, connection: "close" });
        res.end(JSON.stringify(out.body));
        req.destroy();
      }
    });
    req.on("end", () => {
      if (aborted) return;
      const incomingId = req.headers["x-request-id"];
      const requestId =
        typeof incomingId === "string" && /^[A-Za-z0-9._-]{1,128}$/.test(incomingId)
          ? incomingId
          : randomUUID();
      const url = new URL(req.url ?? "/", "http://localhost");
      const method = (req.method ?? "GET").toUpperCase();
      const template = routes.find((r) => r.pattern.test(url.pathname))?.template ?? "unmatched";
      let out: Res;
      if (method === "GET" && url.pathname === "/metrics") {
        res.writeHead(200, {
          "content-type": "text/plain; version=0.0.4",
          "x-request-id": requestId,
        });
        res.end(metricsText());
        count(method, "/metrics", 200);
        return;
      }
      try {
        if (size > MAX_BODY) throw invalid("", `the body exceeds ${MAX_BODY} bytes`);
        out = handle(method, url, req.headers, Buffer.concat(chunks).toString("utf8"));
      } catch (e) {
        if (e instanceof Problem) out = problemRes(e, url.pathname);
        else {
          console.error(e);
          out = problemRes(new Problem(500, "internal", "unexpected error"), url.pathname);
        }
      }
      const headers: Record<string, string> = { "x-request-id": requestId, ...(out.headers ?? {}) };
      if (typeof req.headers.traceparent === "string")
        headers.traceparent = req.headers.traceparent;
      if (out.body !== undefined && !headers["content-type"])
        headers["content-type"] = "application/json";
      res.writeHead(out.status, headers);
      res.end(out.body === undefined ? undefined : JSON.stringify(out.body));
      count(method, template, out.status);
    });
  });

  return {
    server,
    clock,
    get app() {
      return app;
    },
  };
}

export type Oracle = ReturnType<typeof createOracle>;

export function listen(oracle: Oracle, port: number, host = "127.0.0.1"): Promise<Server> {
  return new Promise((resolve) => oracle.server.listen(port, host, () => resolve(oracle.server)));
}
