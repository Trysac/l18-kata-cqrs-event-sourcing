// Request spans exported as OTLP/HTTP JSON (docker-phase D2: Jaeger in the compose stack). One
// SERVER span per HTTP request, joined to the caller's W3C traceparent when one is sent. A small
// exporter instead of the OpenTelemetry SDK: the server needs only this span, and the JSON
// encoding is the stable OTLP 1.x one (hex ids, nanosecond strings).
import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";

export interface OtlpOptions {
  /** Collector base URL, e.g. http://jaeger:4318 (the exporter posts to /v1/traces). */
  endpoint: string;
  serviceName: string;
  /** Flush period (default 2 s) and batch size that forces a flush (default 200). */
  intervalMs?: number;
  maxBatch?: number;
  /** Spans kept while an export is in flight; newer ones are dropped and counted (default 2048). */
  maxQueue?: number;
  /** Per-export timeout (default 10 s). */
  timeoutMs?: number;
}

export interface Span {
  traceId: string;
  spanId: string;
  parentSpanId?: string;
  name: string;
  kind: 2;
  startTimeUnixNano: string;
  endTimeUnixNano: string;
  attributes: { key: string; value: { stringValue: string } | { intValue: string } }[];
  status: { code: 0 | 2 };
}

const TRACEPARENT = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/;

export function otlpFromEnv(env: Record<string, string | undefined>): OtlpOptions | null {
  const endpoint = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  if (!endpoint) return null;
  return { endpoint, serviceName: env.OTEL_SERVICE_NAME ?? "l18-kata-cqrs-event-sourcing" };
}

/** Trace id and parent from a valid traceparent, or a fresh trace. */
export function traceContext(traceparent: unknown): { traceId: string; parentSpanId?: string } {
  const m = typeof traceparent === "string" ? TRACEPARENT.exec(traceparent) : null;
  if (m && !/^0+$/.test(m[1]!)) return { traceId: m[1]!, parentSpanId: m[2]! };
  return { traceId: randomBytes(16).toString("hex") };
}

export function exportBody(serviceName: string, spans: Span[]) {
  return {
    resourceSpans: [
      {
        resource: {
          attributes: [{ key: "service.name", value: { stringValue: serviceName } }],
        },
        scopeSpans: [{ scope: { name: "l18.http", version: "1.0.0" }, spans }],
      },
    ],
  };
}

const nanos = (ms: number) => (BigInt(Math.round(ms * 1000)) * 1000n).toString();

/**
 * Adds the span hooks to the app and returns the closer that flushes the last batch.
 *
 * Memory stays bounded whatever the collector does (E127): one export in flight, each with a
 * timeout, and at most `maxQueue` spans waiting; spans beyond that are dropped and counted, as the
 * OpenTelemetry SDK's batch processor does. Tracing never holds requests or the heap hostage.
 */
export function registerTracing(app: FastifyInstance, o: OtlpOptions): () => Promise<void> {
  const batch: Span[] = [];
  let dropped = 0;
  let inFlight: Promise<void> | null = null;
  const maxBatch = o.maxBatch ?? 200;
  const maxQueue = o.maxQueue ?? 2048;
  const url = new URL("/v1/traces", o.endpoint).toString();
  const started = new WeakMap<object, { at: number; traceId: string; parentSpanId?: string }>();

  const exportOnce = async (spans: Span[]) => {
    try {
      // the collector is a sibling container on the compose network (plain HTTP by design)
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(exportBody(o.serviceName, spans)),
        signal: AbortSignal.timeout(o.timeoutMs ?? 10_000),
      });
      await res.body?.cancel();
      if (!res.ok) console.error(`otlp export: HTTP ${res.status}`);
    } catch (e) {
      console.error("otlp export failed", (e as Error).message);
    }
  };
  /** Exports what is queued, one request at a time, until the queue is empty. */
  const flush = (): Promise<void> => {
    if (inFlight) return inFlight;
    if (batch.length === 0) return Promise.resolve();
    inFlight = (async () => {
      while (batch.length > 0) {
        const spans = batch.splice(0, maxBatch);
        await exportOnce(spans);
      }
      if (dropped > 0) {
        console.error(`otlp export: ${dropped} spans dropped (collector slower than requests)`);
        dropped = 0;
      }
    })().finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
  const timer = setInterval(() => void flush(), o.intervalMs ?? 2000);
  timer.unref();

  app.addHook("onRequest", async (req) => {
    started.set(req, {
      at: performance.timeOrigin + performance.now(),
      ...traceContext(req.headers.traceparent),
    });
  });
  app.addHook("onResponse", async (req, reply) => {
    const s = started.get(req);
    if (!s) return;
    if (batch.length >= maxQueue) {
      dropped++;
      return;
    }
    const end = performance.timeOrigin + performance.now();
    const route = req.routeOptions.url ?? "unmatched";
    batch.push({
      traceId: s.traceId,
      spanId: randomBytes(8).toString("hex"),
      ...(s.parentSpanId ? { parentSpanId: s.parentSpanId } : {}),
      name: `${req.method} ${route}`,
      kind: 2,
      startTimeUnixNano: nanos(s.at),
      endTimeUnixNano: nanos(end),
      attributes: [
        { key: "http.request.method", value: { stringValue: req.method } },
        { key: "http.route", value: { stringValue: route } },
        { key: "http.response.status_code", value: { intValue: String(reply.statusCode) } },
      ],
      status: { code: reply.statusCode >= 500 ? 2 : 0 },
    });
    if (batch.length >= maxBatch) void flush();
  });

  return async () => {
    clearInterval(timer);
    await flush();
  };
}
