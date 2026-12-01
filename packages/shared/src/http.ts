// HTTP platform helpers shared by both implementations: RFC 9457 problems from the spec catalog,
// request-body validation against the spec's JSON Schemas, signed list-bound cursors.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Ajv2020 } from "ajv/dist/2020.js";
import addFormatsModule from "ajv-formats";
import { parse } from "yaml";

export const SPEC_DIR = join(import.meta.dirname, "..", "..", "..", "contract", "katajam-spec");
export const PROBLEM_BASE = "https://katajam.example/problems/";
const SCHEMA_BASE = "https://katajam.example/schemas/";

const catalog = (
  parse(readFileSync(join(SPEC_DIR, "openapi", "problems.yaml"), "utf8")) as {
    problems: { code: string; status: number; title: string }[];
  }
).problems;
// The spec catalog plus this kata's own extension (L18: optimistic append on the event store).
const EXTENSIONS = [
  {
    code: "concurrent-modification",
    status: 409,
    title: "The resource changed concurrently; retry the request",
  },
];
const TITLES = new Map([...catalog, ...EXTENSIONS].map((p) => [p.code, p.title]));
const STATUS = new Map([...catalog, ...EXTENSIONS].map((p) => [p.code, p.status]));

/** HTTP status of a problem code (spec catalog or kata extension). */
export function statusOf(code: string): number {
  const status = STATUS.get(code);
  if (status === undefined) throw new Error(`unknown problem code ${code}`);
  return status;
}

export interface FieldError {
  pointer: string;
  detail: string;
}

/** An error that maps to an RFC 9457 problem of the spec catalog. */
export class Problem extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: FieldError[] | undefined;
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    code: string,
    detail: string,
    errors?: FieldError[],
    headers: Record<string, string> = {},
  ) {
    super(detail);
    if (!TITLES.has(code)) throw new Error(`unknown problem code ${code}`);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.headers = headers;
  }
}

export function problemBody(p: Problem, instance: string): Record<string, unknown> {
  return {
    type: PROBLEM_BASE + p.code,
    title: TITLES.get(p.code),
    status: p.status,
    detail: p.message,
    instance,
    code: p.code,
    ...(p.errors ? { errors: p.errors } : {}),
  };
}

export const invalid = (pointer: string, detail: string) =>
  new Problem(400, "validation-failed", detail, [{ pointer, detail }]);

// ---------------------------------------------------------------- schema validation
type AddFormats = (ajv: Ajv2020) => Ajv2020;
const addFormats = ((addFormatsModule as unknown as { default?: AddFormats }).default ??
  addFormatsModule) as unknown as AddFormats;
const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv);
for (const f of readdirSync(join(SPEC_DIR, "schemas")).filter((n) => n.endsWith(".schema.json"))) {
  ajv.addSchema(JSON.parse(readFileSync(join(SPEC_DIR, "schemas", f), "utf8")) as object);
}

/** Throws 400 validation-failed with JSON pointers when `body` does not match `<file>#/$defs/<def>`. */
export function validateBody(schema: string, body: unknown): void {
  const fn = ajv.getSchema(SCHEMA_BASE + schema);
  if (!fn) throw new Error(`unknown schema ${schema}`);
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
  throw new Problem(400, "validation-failed", "the request body does not match the schema", errors);
}

// ---------------------------------------------------------------- cursors
const cursorKey = randomBytes(32);

/** Opaque, signed cursor bound to one list (spec domain.md §9). */
export function encodeCursor(key: string | null, list: string): string | null {
  if (key === null) return null;
  const payload = Buffer.from(JSON.stringify({ k: key, l: list })).toString("base64url");
  const mac = createHmac("sha256", cursorKey).update(payload).digest("base64url").slice(0, 16);
  return `${payload}.${mac}`;
}

export function decodeCursor(raw: string | undefined, list: string): string | null {
  if (raw === undefined) return null;
  const bad = new Problem(
    400,
    "invalid-cursor",
    "the cursor is malformed or was not issued for this list",
  );
  const [payload, mac] = raw.split(".");
  if (!payload || !mac) throw bad;
  const expected = createHmac("sha256", cursorKey).update(payload).digest("base64url").slice(0, 16);
  if (expected.length !== mac.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(mac)))
    throw bad;
  try {
    const { k, l } = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      k: unknown;
      l: unknown;
    };
    if (typeof k !== "string" || l !== list) throw bad;
    return k;
  } catch {
    throw bad;
  }
}

export function limitOf(raw: string | undefined): number {
  if (raw === undefined) return 20;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 100)
    throw invalid("/limit", "limit must be an integer 1..100");
  return n;
}

export const REQUEST_ID = /^[A-Za-z0-9._-]{1,128}$/;
export const TRACEPARENT = /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;
export const IDEMPOTENCY_KEY = /^[\x21-\x7E]{1,128}$/;
export const IDEMPOTENCY_TTL_MS = 24 * 3600_000;

export const newId = (prefix: string): string => `${prefix}_${randomBytes(6).toString("hex")}`;
