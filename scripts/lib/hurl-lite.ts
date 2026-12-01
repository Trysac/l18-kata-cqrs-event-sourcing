// Interim runner for the subset of Hurl 8 the KataJam suite uses (devlog E104): requests with
// headers, [Options] retry, [QueryStringParams], JSON or ``` bodies, HTTP status, [Captures]
// and [Asserts] on jsonpath/header/body. It stands in for the hurl binary until its download is
// authorized (odd/tasks/l18.md, needs-miguel); it is validated against the reference oracle first.
import { readFileSync } from "node:fs";

interface Entry {
  line: number;
  method: string;
  url: string;
  headers: [string, string][];
  query: [string, string][];
  body: string | null;
  retry: number;
  retryInterval: number;
  status: number;
  captures: [string, string][];
  asserts: string[];
}

export function parseHurl(text: string): Entry[] {
  const lines = text.split(/\r?\n/);
  const entries: Entry[] = [];
  let e: Entry | null = null;
  let section: "request" | "options" | "query" | "captures" | "asserts" | "response" = "request";
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i]!;
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const req = /^(GET|POST|PUT|DELETE|PATCH) (\S+)$/.exec(line);
    if (req) {
      e = {
        line: i + 1,
        method: req[1]!,
        url: req[2]!,
        headers: [],
        query: [],
        body: null,
        retry: 0,
        retryInterval: 1000,
        status: 0,
        captures: [],
        asserts: [],
      };
      entries.push(e);
      section = "request";
      continue;
    }
    if (!e) throw new Error(`line ${i + 1}: content before the first request`);
    const http = /^HTTP (\d{3})$/.exec(line);
    if (http) {
      e.status = Number(http[1]);
      section = "response";
      continue;
    }
    const sec = /^\[(\w+)\]$/.exec(line);
    if (sec) {
      const name = sec[1]!;
      section =
        name === "Options"
          ? "options"
          : name === "QueryStringParams"
            ? "query"
            : name === "Captures"
              ? "captures"
              : name === "Asserts"
                ? "asserts"
                : (() => {
                    throw new Error(`line ${i + 1}: unsupported section [${name}]`);
                  })();
      continue;
    }
    if (line === "```") {
      const body: string[] = [];
      while (lines[++i]!.trim() !== "```") body.push(lines[i]!);
      e.body = body.join("\n");
      continue;
    }
    if (section === "request" && (line.startsWith("{") || line.startsWith("["))) {
      e.body = line;
      continue;
    }
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (section === "request" && kv) e.headers.push([kv[1]!, kv[2]!]);
    else if (section === "options" && kv) {
      if (kv[1] === "retry") e.retry = Number(kv[2]);
      else if (kv[1] === "retry-interval") e.retryInterval = Number(kv[2]);
      else throw new Error(`line ${i + 1}: unsupported option ${kv[1]}`);
    } else if (section === "query" && kv) e.query.push([kv[1]!, kv[2]!]);
    else if (section === "captures" && kv) e.captures.push([kv[1]!, kv[2]!]);
    else if (section === "asserts") e.asserts.push(line);
    else throw new Error(`line ${i + 1}: cannot parse "${line}"`);
  }
  return entries;
}

// ------------------------------------------------------------------ jsonpath (suite subset)
type Nodes = { definite: boolean; values: unknown[] };

function tokens(path: string): string[] {
  if (!path.startsWith("$")) throw new Error(`jsonpath must start with $: ${path}`);
  const out: string[] = [];
  const re = /\.([A-Za-z_][A-Za-z0-9_-]*)|\['([^']+)'\]|\[(\d+|\*|\?\(.*?\))\]|\.\*/gy;
  re.lastIndex = 1;
  while (re.lastIndex < path.length) {
    const m = re.exec(path);
    if (!m) throw new Error(`unsupported jsonpath ${path}`);
    const key = m[1] ?? m[2];
    out.push(key !== undefined ? `.${key}` : m[3] !== undefined ? `[${m[3]}]` : "[*]");
  }
  return out;
}

function get(v: unknown, dotted: string): unknown {
  return dotted
    .split(".")
    .filter(Boolean)
    .reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as never)[k] : undefined), v);
}

export function jsonpath(doc: unknown, path: string): Nodes {
  let values: unknown[] = [doc];
  let definite = true;
  for (const t of tokens(path)) {
    const next: unknown[] = [];
    for (const v of values) {
      if (t.startsWith(".")) {
        if (v && typeof v === "object" && !Array.isArray(v) && t.slice(1) in v)
          next.push((v as Record<string, unknown>)[t.slice(1)]);
      } else if (t === "[*]") {
        definite = false;
        if (Array.isArray(v)) next.push(...v);
        else if (v && typeof v === "object") next.push(...Object.values(v));
      } else if (t.startsWith("[?(")) {
        definite = false;
        const f = /^\[\?\(@\.([\w.-]+) == '([^']*)'\)\]$/.exec(t);
        if (!f) throw new Error(`unsupported filter ${t}`);
        if (Array.isArray(v)) next.push(...v.filter((x) => get(x, f[1]!) === f[2]));
      } else {
        const n = Number(t.slice(1, -1));
        if (Array.isArray(v) && n < v.length) next.push(v[n]);
      }
    }
    values = next;
  }
  return { definite, values };
}

// ------------------------------------------------------------------ predicates
function literal(s: string, vars: Record<string, string>): unknown {
  const t = interpolate(s.trim(), vars);
  if (t.startsWith('"')) return JSON.parse(t) as string;
  if (t === "null") return null;
  if (t === "true" || t === "false") return t === "true";
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  throw new Error(`unsupported literal ${s}`);
}

function predicate(actual: unknown, exists: boolean, pred: string, vars: Record<string, string>) {
  let rest = pred.trim();
  let neg = false;
  if (rest.startsWith("not ")) {
    neg = true;
    rest = rest.slice(4).trim();
  }
  const [op, ...args] = rest.split(/\s+/);
  const arg = rest.slice(op!.length);
  let ok: boolean;
  switch (op) {
    case "exists":
      ok = exists;
      break;
    case "isString":
      ok = exists && typeof actual === "string";
      break;
    case "isCollection":
      ok = exists && typeof actual === "object" && actual !== null;
      break;
    case "==":
    case "!=": {
      const want = literal(arg, vars);
      const eq = exists && JSON.stringify(actual) === JSON.stringify(want);
      ok = op === "==" ? eq : !eq;
      break;
    }
    case ">=":
    case ">":
    case "<=":
    case "<": {
      const want = literal(arg, vars) as number;
      const a = actual as number;
      ok =
        exists &&
        (op === ">=" ? a >= want : op === ">" ? a > want : op === "<=" ? a <= want : a < want);
      break;
    }
    case "contains": {
      const want = literal(arg, vars);
      ok =
        exists &&
        (Array.isArray(actual)
          ? actual.some((x) => JSON.stringify(x) === JSON.stringify(want))
          : typeof actual === "string" && actual.includes(want as string));
      break;
    }
    case "startsWith":
      ok = exists && typeof actual === "string" && actual.startsWith(literal(arg, vars) as string);
      break;
    case "matches":
      ok =
        exists &&
        typeof actual === "string" &&
        new RegExp(literal(arg, vars) as string).test(actual);
      break;
    default:
      throw new Error(`unsupported predicate ${op} (${args.join(" ")})`);
  }
  return neg ? !ok : ok;
}

const interpolate = (s: string, vars: Record<string, string>) =>
  s.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => {
    if (!(k in vars)) throw new Error(`undefined variable ${k}`);
    return vars[k]!;
  });

interface Response {
  status: number;
  headers: Headers;
  text: string;
  json: unknown;
}

function query(res: Response, expr: string): { value: unknown; exists: boolean; rest: string } {
  const m = /^(jsonpath|header) "((?:[^"\\]|\\.)*)"\s*(.*)$/.exec(expr);
  if (m) {
    const target = JSON.parse(`"${m[2]}"`) as string;
    let rest = m[3]!;
    let value: unknown;
    let exists: boolean;
    if (m[1] === "header") {
      const h = res.headers.get(target);
      value = h;
      exists = h !== null;
    } else {
      const nodes = jsonpath(res.json, target);
      if (nodes.definite) {
        exists = nodes.values.length > 0;
        value = nodes.values[0];
      } else {
        exists = true;
        value = nodes.values;
      }
    }
    if (rest.startsWith("count ")) {
      value = Array.isArray(value) ? value.length : undefined;
      exists = value !== undefined;
      rest = rest.slice(6);
    }
    return { value, exists, rest };
  }
  const b = /^body\s+(.*)$/.exec(expr);
  if (b) return { value: res.text, exists: true, rest: b[1]! };
  throw new Error(`unsupported query ${expr}`);
}

export interface FileResult {
  file: string;
  ok: boolean;
  requests: number;
  failure?: string;
}

/** Runs one Hurl file; stops at the first failing entry like `hurl --test`. */
export async function runHurlFile(file: string, baseUrl: string): Promise<FileResult> {
  try {
    return await run(file, baseUrl);
  } catch (e) {
    return { file, ok: false, requests: 0, failure: `runner error: ${(e as Error).message}` };
  }
}

async function run(file: string, baseUrl: string): Promise<FileResult> {
  const entries = parseHurl(readFileSync(file, "utf8"));
  const vars: Record<string, string> = { base_url: baseUrl };
  let n = 0;
  for (const e of entries) {
    n++;
    let failure: string | null = null;
    for (let attempt = 0; attempt <= e.retry; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, e.retryInterval));
      failure = null;
      const url = new URL(interpolate(e.url, vars));
      for (const [k, v] of e.query) url.searchParams.append(k, interpolate(v, vars));
      const headers: Record<string, string> = {};
      for (const [k, v] of e.headers) headers[k] = interpolate(v, vars);
      const body = e.body === null ? undefined : interpolate(e.body, vars);
      if (body !== undefined && !Object.keys(headers).some((k) => /^content-type$/i.test(k)))
        headers["Content-Type"] = "application/json";
      const r = await fetch(url, { method: e.method, headers, body });
      const text = await r.text();
      let json: unknown;
      try {
        json = text ? JSON.parse(text) : undefined;
      } catch {
        json = undefined;
      }
      const res: Response = { status: r.status, headers: r.headers, text, json };
      const where = `line ${e.line} ${e.method} ${url.pathname}`;
      if (res.status !== e.status) {
        failure = `${where}: status ${res.status}, expected ${e.status}: ${text.slice(0, 300)}`;
        continue;
      }
      const captured: Record<string, string> = {};
      for (const [name, expr] of e.captures) {
        const q = query(res, expr);
        if (!q.exists || q.value === undefined) {
          failure = `${where}: capture ${name} (${expr}) found nothing`;
          break;
        }
        captured[name] = typeof q.value === "string" ? q.value : JSON.stringify(q.value);
      }
      if (failure) continue;
      for (const a of e.asserts) {
        const q = query(res, a);
        if (!predicate(q.value, q.exists, q.rest, { ...vars, ...captured })) {
          failure = `${where}: assert failed: ${a} (actual ${JSON.stringify(q.value)})`;
          break;
        }
      }
      if (!failure) {
        Object.assign(vars, captured);
        break;
      }
    }
    if (failure) return { file, ok: false, requests: n, failure };
  }
  return { file, ok: true, requests: n };
}
