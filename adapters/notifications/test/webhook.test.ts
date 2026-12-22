// CS3 webhook notifier with an injected transport (no network): the published test vector, the
// structured-mode request a receiver can verify with its secret, and the backoff on failures.
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { signWebhook, type WebhookDelivery } from "#shared/webhook-signature.ts";
import {
  CapturingTransport,
  DEAD_LETTERS_KEPT,
  WebhookNotifier,
  type WebhookTransport,
} from "#adapters/notifications/webhook.ts";

const SECRET = "whsec-katajam-test-vector-000000000000";
const event = {
  specversion: "1.0",
  id: "evt_000001",
  source: "/katajam/jams",
  type: "dev.katajam.jams.JamPhaseChanged.v1",
  subject: "jam_1",
  time: "2027-03-08T12:00:00Z",
  datacontenttype: "application/json",
  data: { jamId: "jam_1", slug: "hook-jam", from: "draft", to: "registration" },
};
const target = { webhookId: "whk_1", url: "https://hooks.example.test/katajam", secret: SECRET };

describe("webhook notifier (CS3)", () => {
  it("reproduces the published test vector", () => {
    const body =
      '{"specversion":"1.0","id":"evt_000001","type":"dev.katajam.jams.JamPhaseChanged.v1"}';
    expect(signWebhook(SECRET, 1804507200, body)).toBe(
      "t=1804507200,v1=0369240653e991a968b069ab85937347a239367248c7ffa9060de2eaca644adc",
    );
  });

  it("sends the CloudEvent in structured mode, signed so the receiver can verify it", async () => {
    const transport = new CapturingTransport();
    const notifier = new WebhookNotifier(async () => [target], transport);
    await notifier.notify(event);
    await notifier.idle();
    expect(transport.deliveries).toHaveLength(1);
    const d = transport.deliveries[0]!;
    expect(d).toMatchObject({ webhookId: "whk_1", url: target.url, at: event.time });
    expect(JSON.parse(d.body)).toEqual(event);
    expect(d.headers["content-type"]).toBe("application/cloudevents+json");
    expect(d.headers["katajam-event-id"]).toBe("evt_000001");
    const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(d.headers["katajam-signature"]!)!;
    expect(m[1]).toBe("1804507200");
    expect(m[2]).toBe(createHmac("sha256", SECRET).update(`${m[1]}.${d.body}`).digest("hex"));
  });

  it("sends nothing when no subscription wants the event", async () => {
    const transport = new CapturingTransport();
    await new WebhookNotifier(async () => [], transport).notify(event);
    expect(transport.deliveries).toEqual([]);
  });

  it("retries with exponential backoff, then gives up without blocking the outbox", async () => {
    const waits: number[] = [];
    const sent: WebhookDelivery[] = [];
    let failures = 2;
    const flaky: WebhookTransport = {
      send: async (d) => {
        if (failures-- > 0) throw new Error("503");
        sent.push(d);
      },
    };
    const sleep = async (ms: number) => void waits.push(ms);
    const retrying = new WebhookNotifier(async () => [target], flaky, { sleep });
    await retrying.notify(event);
    await retrying.idle();
    expect(waits).toEqual([500, 1000]);
    expect(sent).toHaveLength(1);

    waits.length = 0;
    const dead: WebhookTransport = { send: async () => Promise.reject(new Error("down")) };
    const giving = new WebhookNotifier(async () => [target], dead, {
      sleep,
      report: () => undefined,
    });
    await expect(giving.notify(event)).resolves.toBeUndefined();
    await giving.idle();
    expect(waits).toEqual([500, 1000, 2000]);
  });

  it("delivers off the caller's chain, with bounded concurrency and queue", async () => {
    let inFlight = 0;
    let peak = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const slow: WebhookTransport = {
      send: async () => {
        inFlight += 1;
        peak = Math.max(peak, inFlight);
        await gate;
        inFlight -= 1;
      },
    };
    const targets = Array.from({ length: 5 }, (_, i) => ({ ...target, webhookId: `whk_${i}` }));
    const notifier = new WebhookNotifier(async () => targets, slow, {
      concurrency: 2,
      maxQueued: 2,
      report: () => undefined,
    });
    // notify returns while every delivery is still pending
    await notifier.notify(event);
    expect(inFlight).toBe(2);
    expect(notifier.dropped).toBe(1);
    release();
    await notifier.idle();
    expect(peak).toBe(2);
    expect(inFlight).toBe(0);
  });

  it("counts, keeps and reports every lost delivery: give-up and overflow (review C1)", async () => {
    const reports: string[] = [];
    const dead: WebhookTransport = { send: async () => Promise.reject(new Error("HTTP 503")) };
    const giving = new WebhookNotifier(async () => [target], dead, {
      sleep: async () => undefined,
      report: (m) => reports.push(m),
    });
    await giving.notify(event);
    await giving.idle();
    expect(giving.gaveUp).toBe(1);
    expect(giving.deadLetters).toEqual([
      {
        deliveryId: "dlv_000001",
        webhookId: "whk_1",
        eventId: "evt_000001",
        reason: "gave-up",
        detail: "HTTP 503",
        attempts: 4,
      },
    ]);
    expect(reports).toEqual([expect.stringMatching(/gave-up webhook=whk_1 event=evt_000001/)]);

    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const held: WebhookTransport = { send: () => gate };
    const targets = Array.from({ length: 4 }, (_, i) => ({ ...target, webhookId: `whk_${i}` }));
    const full = new WebhookNotifier(async () => targets, held, {
      concurrency: 1,
      maxQueued: 1,
      report: (m) => reports.push(m),
    });
    await full.notify(event);
    expect(full.dropped).toBe(2);
    expect(full.deadLetters.map((d) => [d.webhookId, d.reason])).toEqual([
      ["whk_2", "queue-full"],
      ["whk_3", "queue-full"],
    ]);
    expect(reports.filter((m) => m.includes("queue-full"))).toHaveLength(2);
    release();
    await full.idle();
  });

  it("keeps only the last dead letters", async () => {
    const dead: WebhookTransport = { send: async () => Promise.reject(new Error("down")) };
    const n = new WebhookNotifier(async () => [target], dead, {
      attempts: 1,
      report: () => undefined,
    });
    for (let i = 0; i < DEAD_LETTERS_KEPT + 5; i++) await n.notify({ ...event, id: `evt_${i}` });
    await n.idle();
    expect(n.gaveUp).toBe(DEAD_LETTERS_KEPT + 5);
    expect(n.deadLetters).toHaveLength(DEAD_LETTERS_KEPT);
    expect(n.deadLetters[0]!.eventId).toBe("evt_5");
  });
});
