// OTLP/HTTP JSON request spans (docker-phase D2, Jaeger): trace context, the export body and one
// exported span per request against an in-process collector.
import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import {
  exportBody,
  otlpFromEnv,
  registerTracing,
  traceContext,
  type Span,
} from "#adapters/telemetry/otlp.ts";

describe("OTLP request spans (D2, Jaeger)", () => {
  it("is off unless OTEL_EXPORTER_OTLP_ENDPOINT is set", () => {
    expect(otlpFromEnv({})).toBeNull();
    expect(otlpFromEnv({ OTEL_EXPORTER_OTLP_ENDPOINT: "http://jaeger:4318" })).toEqual({
      endpoint: "http://jaeger:4318",
      serviceName: "l18-kata-cqrs-event-sourcing",
    });
  });

  it("joins a valid traceparent and starts a trace otherwise", () => {
    const tp = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
    expect(traceContext(tp)).toEqual({
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      parentSpanId: "00f067aa0ba902b7",
    });
    for (const bad of [undefined, "nope", `00-${"0".repeat(32)}-00f067aa0ba902b7-01`]) {
      const c = traceContext(bad);
      expect(c.traceId).toMatch(/^[0-9a-f]{32}$/);
      expect(c.parentSpanId).toBeUndefined();
    }
  });

  it("wraps spans in one resource with the service name", () => {
    const body = exportBody("svc", []);
    expect(body.resourceSpans[0]!.resource.attributes).toEqual([
      { key: "service.name", value: { stringValue: "svc" } },
    ]);
  });

  it("exports one SERVER span per request to /v1/traces", async () => {
    const received: { resourceSpans: { scopeSpans: { spans: Span[] }[] }[] }[] = [];
    const collector = Fastify();
    collector.post("/v1/traces", async (req) => {
      received.push(req.body as (typeof received)[number]);
      return {};
    });
    await collector.listen({ port: 0, host: "127.0.0.1" });
    const port = (collector.server.address() as { port: number }).port;

    const app = Fastify();
    const close = registerTracing(app, {
      endpoint: `http://127.0.0.1:${port}`,
      serviceName: "l18-test",
      intervalMs: 60_000,
    });
    app.get("/items/:id", async () => ({ ok: true }));
    const tp = "00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01";
    await app.inject({ method: "GET", url: "/items/1", headers: { traceparent: tp } });
    await app.inject({ method: "GET", url: "/missing" });
    await close();
    await app.close();
    await collector.close();

    const spans = received.flatMap((b) => b.resourceSpans[0]!.scopeSpans[0]!.spans);
    expect(spans.map((s) => s.name)).toEqual(["GET /items/:id", "GET unmatched"]);
    expect(spans[0]).toMatchObject({
      traceId: "4bf92f3577b34da6a3ce929d0e0e4736",
      parentSpanId: "00f067aa0ba902b7",
      kind: 2,
      status: { code: 0 },
    });
    expect(BigInt(spans[0]!.endTimeUnixNano)).toBeGreaterThanOrEqual(
      BigInt(spans[0]!.startTimeUnixNano),
    );
    expect(spans[1]!.attributes).toContainEqual({
      key: "http.response.status_code",
      value: { intValue: "404" },
    });
  });

  it("keeps one export in flight and drops spans past the queue bound (E127)", async () => {
    let concurrent = 0;
    let maxConcurrent = 0;
    let spansReceived = 0;
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const collector = Fastify({ bodyLimit: 10 * 1024 * 1024 });
    collector.post("/v1/traces", async (req) => {
      maxConcurrent = Math.max(maxConcurrent, ++concurrent);
      await held; // a collector that stopped answering
      concurrent--;
      const body = req.body as { resourceSpans: { scopeSpans: { spans: Span[] }[] }[] };
      spansReceived += body.resourceSpans[0]!.scopeSpans[0]!.spans.length;
      return {};
    });
    await collector.listen({ port: 0, host: "127.0.0.1" });
    const port = (collector.server.address() as { port: number }).port;
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const app = Fastify();
    const close = registerTracing(app, {
      endpoint: `http://127.0.0.1:${port}`,
      serviceName: "l18-test",
      intervalMs: 60_000,
      maxBatch: 10,
      maxQueue: 50,
    });
    app.get("/ping", async () => ({ ok: true }));
    for (let i = 0; i < 1000; i++) await app.inject({ method: "GET", url: "/ping" });
    await new Promise((r) => setTimeout(r, 50));
    expect(maxConcurrent).toBe(1);

    release();
    await close();
    await app.close();
    await collector.close();
    expect(errors).toHaveBeenCalledWith(expect.stringMatching(/spans dropped/));
    errors.mockRestore();
    expect(maxConcurrent).toBe(1);
    expect(spansReceived).toBeGreaterThan(0);
    expect(spansReceived).toBeLessThanOrEqual(10 + 50); // the batch in flight plus the bounded queue
  });
});
