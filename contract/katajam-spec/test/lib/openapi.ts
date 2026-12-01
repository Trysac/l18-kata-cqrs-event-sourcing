// Response conformance against openapi/katajam.openapi.yaml: every response of the oracle must use a
// documented status and match the documented schema and content type.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { createAjv, SCHEMA_BASE } from "../../scripts/lib/schemas.ts";
import { repoRoot } from "../../scripts/lib/tools.ts";

interface Operation {
  method: string;
  template: string;
  pattern: RegExp;
  responses: Record<string, { content?: Record<string, { schema?: { $ref?: string } }> }>;
}

type Json = Record<string, unknown>;

const doc = parse(readFileSync(join(repoRoot, "openapi", "katajam.openapi.yaml"), "utf8")) as {
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, Json>; responses: Record<string, Json> };
};

const COMPONENT_BASE = "https://katajam.example/openapi/components/";

function rewriteRefs(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(rewriteRefs);
  if (node && typeof node === "object") {
    const out: Json = {};
    for (const [k, v] of Object.entries(node)) {
      if (k === "$ref" && typeof v === "string") out[k] = resolveRef(v);
      else out[k] = rewriteRefs(v);
    }
    return out;
  }
  return node;
}

function resolveRef(ref: string): string {
  if (ref.startsWith("../schemas/")) return SCHEMA_BASE + ref.slice("../schemas/".length);
  if (ref.startsWith("#/components/schemas/"))
    return COMPONENT_BASE + ref.slice("#/components/schemas/".length);
  throw new Error(`unsupported $ref ${ref}`);
}

export const ajv = createAjv();
for (const [name, schema] of Object.entries(doc.components.schemas)) {
  ajv.addSchema({ $id: COMPONENT_BASE + name, ...(rewriteRefs(schema) as Json) });
}

export const operations: Operation[] = [];
for (const [template, item] of Object.entries(doc.paths)) {
  for (const [method, op] of Object.entries(item)) {
    if (!["get", "post", "put", "delete"].includes(method)) continue;
    const responses: Operation["responses"] = {};
    for (const [status, r] of Object.entries((op as { responses: Json }).responses)) {
      const ref = (r as { $ref?: string }).$ref;
      responses[status] = (
        ref ? doc.components.responses[ref.split("/").pop()!] : r
      ) as Operation["responses"][string];
    }
    const pattern = new RegExp(
      "^" + template.replace(/\./g, "\\.").replace(/\{\w+\}/g, "[^/]+") + "$",
    );
    operations.push({ method: method.toUpperCase(), template, pattern, responses });
  }
}

export const exercised = new Set<string>();

/** Throws when the response is not described by the contract. */
export function checkResponse(
  method: string,
  path: string,
  status: number,
  contentType: string,
  body: unknown,
): void {
  const op = operations
    .filter((o) => o.method === method && o.pattern.test(path))
    // the most specific template wins (fewest path parameters)
    .sort(
      (a, b) => (a.template.match(/\{/g)?.length ?? 0) - (b.template.match(/\{/g)?.length ?? 0),
    )[0];
  if (!op) throw new Error(`${method} ${path} is not in the OpenAPI document`);
  exercised.add(`${op.method} ${op.template}`);
  const resp = op.responses[String(status)];
  if (!resp) throw new Error(`${method} ${op.template} returned undocumented status ${status}`);
  if (!resp.content) {
    if (body !== undefined && body !== "")
      throw new Error(`${method} ${op.template} ${status} must have no body`);
    return;
  }
  const media = Object.keys(resp.content).find((m) => contentType.startsWith(m));
  if (!media)
    throw new Error(
      `${method} ${op.template} ${status}: content type ${contentType} not documented`,
    );
  const ref = resp.content[media]!.schema?.$ref;
  if (!ref) return;
  const fn = ajv.getSchema(resolveRef(ref))!;
  if (!fn(body)) {
    const errs = (fn.errors ?? []).map((e) => `${e.instancePath} ${e.message}`).join("; ");
    throw new Error(`${method} ${op.template} ${status} violates ${ref}: ${errs}`);
  }
}
