// Secondary adapter (CS3): pushes each published CloudEvent, in structured mode and HMAC-signed,
// to the webhooks that want it. The application decides the targets; this adapter only signs and
// sends. Delivery is at least once: a failed send is retried with exponential backoff (500 ms,
// 1 s, 2 s), then given up so the outbox keeps moving; receivers deduplicate by KataJam-Event-Id.
// Delivery runs off the dispatcher chain (security review m1): `notify` only resolves the targets
// and queues one delivery per target; at most `concurrency` deliveries are in flight and at most
// `maxQueued` wait, so a slow receiver never delays the next notifier (the CS5 cache erasure).
import { lookup as dnsLookup, type LookupAddress, type LookupAllOptions } from "node:dns";
import { request, type RequestOptions } from "node:https";
import { BlockList, isIP } from "node:net";
import { webhookHeaders, type WebhookDelivery } from "#shared/webhook-signature.ts";
import type { Notifier } from "#application/ports.ts";
import type { WebhookTarget } from "#application/usecases.ts";

/** Sends one delivery; throws when the receiver did not accept it. */
export interface WebhookTransport {
  send(delivery: WebhookDelivery): Promise<void>;
}

export interface WebhookNotifierOptions {
  attempts?: number;
  baseDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Deliveries in flight at once (default 4). */
  concurrency?: number;
  /** Deliveries waiting for a slot (default 1,000); beyond it a new delivery is dropped and counted. */
  maxQueued?: number;
  /** Where a lost delivery is reported (default `console.error`). */
  report?: (message: string) => void;
}

/** A delivery that was not delivered: the queue was full, or every attempt failed (review C1). */
export interface DeadLetter {
  deliveryId: string;
  webhookId: string;
  eventId: string;
  reason: "queue-full" | "gave-up";
  detail: string;
  attempts: number;
}

/** Dead letters kept for inspection; the counters keep the totals. */
export const DEAD_LETTERS_KEPT = 100;

export class WebhookNotifier implements Notifier {
  private readonly targets: (event: Record<string, unknown>) => Promise<WebhookTarget[]>;
  private readonly transport: WebhookTransport;
  private readonly attempts: number;
  private readonly baseDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly concurrency: number;
  private readonly maxQueued: number;
  private readonly waiting: WebhookDelivery[] = [];
  private active = 0;
  private idleWaiters: (() => void)[] = [];
  private delivered = 0;
  private readonly report: (message: string) => void;
  /** Deliveries dropped because the queue was full. */
  dropped = 0;
  /** Deliveries given up after every attempt failed. */
  gaveUp = 0;
  /** The last `DEAD_LETTERS_KEPT` lost deliveries, oldest first. */
  readonly deadLetters: DeadLetter[] = [];

  constructor(
    targets: (event: Record<string, unknown>) => Promise<WebhookTarget[]>,
    transport: WebhookTransport,
    opts: WebhookNotifierOptions = {},
  ) {
    this.targets = targets;
    this.transport = transport;
    this.attempts = opts.attempts ?? 4;
    this.baseDelayMs = opts.baseDelayMs ?? 500;
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.concurrency = opts.concurrency ?? 4;
    this.maxQueued = opts.maxQueued ?? 1000;
    this.report = opts.report ?? ((m) => console.error(m));
  }

  /** Lost deliveries are counted, kept and logged; never silent (review C1). */
  private lose(
    delivery: WebhookDelivery,
    reason: DeadLetter["reason"],
    detail: string,
    attempts: number,
  ) {
    if (reason === "queue-full") this.dropped += 1;
    else this.gaveUp += 1;
    const eventId = delivery.headers["katajam-event-id"] ?? eventIdOf(delivery.body);
    if (this.deadLetters.length >= DEAD_LETTERS_KEPT) this.deadLetters.shift();
    this.deadLetters.push({
      deliveryId: delivery.id,
      webhookId: delivery.webhookId,
      eventId,
      reason,
      detail,
      attempts,
    });
    this.report(
      `webhook delivery lost: ${reason} webhook=${delivery.webhookId} event=${eventId} delivery=${delivery.id} attempts=${attempts}: ${detail}`,
    );
  }

  async notify(event: Record<string, unknown>): Promise<void> {
    const targets = await this.targets(event);
    if (targets.length === 0) return;
    const body = JSON.stringify(event);
    const envelope = { id: String(event.id), time: String(event.time) };
    for (const t of targets) {
      this.delivered += 1;
      this.enqueue({
        id: `dlv_${String(this.delivered).padStart(6, "0")}`,
        webhookId: t.webhookId,
        url: t.url,
        headers: webhookHeaders(t.secret, envelope, body),
        body,
        at: envelope.time,
      });
    }
  }

  /** Resolves once no delivery is queued or in flight (tests, shutdown). */
  idle(): Promise<void> {
    if (this.active === 0 && this.waiting.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private enqueue(delivery: WebhookDelivery): void {
    if (this.waiting.length >= this.maxQueued) {
      this.lose(delivery, "queue-full", `${this.maxQueued} deliveries already waiting`, 0);
      return;
    }
    this.waiting.push(delivery);
    this.pump();
  }

  private pump(): void {
    while (this.active < this.concurrency && this.waiting.length > 0) {
      const next = this.waiting.shift()!;
      this.active += 1;
      void this.deliver(next).finally(() => {
        this.active -= 1;
        this.pump();
        if (this.active === 0 && this.waiting.length === 0) {
          for (const resolve of this.idleWaiters.splice(0)) resolve();
        }
      });
    }
  }

  private async deliver(delivery: WebhookDelivery): Promise<void> {
    let last = "";
    for (let attempt = 0; attempt < this.attempts; attempt++) {
      if (attempt > 0) await this.sleep(this.baseDelayMs * 2 ** (attempt - 1));
      try {
        await this.transport.send(delivery);
        return;
      } catch (e) {
        // retried below; after the last attempt the delivery is given up (counted, kept, logged)
        // so one dead endpoint never blocks the outbox
        last = e instanceof Error ? e.message : String(e);
      }
    }
    this.lose(delivery, "gave-up", last, this.attempts);
  }
}

function eventIdOf(body: string): string {
  try {
    return String((JSON.parse(body) as { id?: unknown }).id ?? "");
  } catch {
    return "";
  }
}

/** Test mode: deliveries are captured instead of sent (`GET /__test__/webhook-deliveries`). */
export class CapturingTransport implements WebhookTransport {
  readonly deliveries: WebhookDelivery[] = [];
  async send(delivery: WebhookDelivery): Promise<void> {
    if (this.deliveries.length >= 1000) this.deliveries.shift();
    this.deliveries.push(delivery);
  }
  clear(): void {
    this.deliveries.length = 0;
  }
}

/** Networks a webhook may never reach: loopback, private, link-local, CGNAT, multicast, reserved. */
// one list per family: a BlockList matches an IPv4 address against IPv4-mapped IPv6 rules too
const BLOCKED = (() => {
  const ipv4 = new BlockList();
  const ipv6 = new BlockList();
  const v4: [string, number][] = [
    ["0.0.0.0", 8],
    ["10.0.0.0", 8],
    ["100.64.0.0", 10],
    ["127.0.0.0", 8],
    ["169.254.0.0", 16],
    ["172.16.0.0", 12],
    ["192.0.0.0", 24],
    ["192.168.0.0", 16],
    ["198.18.0.0", 15],
    ["224.0.0.0", 4],
    ["240.0.0.0", 4],
  ];
  const v6: [string, number][] = [
    ["::", 128],
    ["::1", 128],
    ["::ffff:0:0", 96], // IPv4-mapped: judged as blocked rather than unwrapped
    ["64:ff9b::", 96],
    ["fc00::", 7],
    ["fe80::", 10],
    ["ff00::", 8],
  ];
  for (const [net, prefix] of v4) ipv4.addSubnet(net, prefix, "ipv4");
  for (const [net, prefix] of v6) ipv6.addSubnet(net, prefix, "ipv6");
  return { ipv4, ipv6 };
})();

/** True when a webhook may be delivered to this IP address (T17 S1: no SSRF into the network). */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 0) return false;
  return family === 4 ? !BLOCKED.ipv4.check(address, "ipv4") : !BLOCKED.ipv6.check(address, "ipv6");
}

type Lookup = NonNullable<RequestOptions["lookup"]>;

const blockedHost = (host: string) =>
  Object.assign(new Error(`webhook host ${host} is not a public address`), { code: "EBLOCKED" });

/**
 * DNS lookup for the connection itself: only public addresses are returned, so a name that
 * resolves (or re-resolves, DNS rebinding) to an internal address is never connected to.
 */
export function publicLookup(resolve: typeof dnsLookup = dnsLookup): Lookup {
  return ((hostname: string, options: LookupAllOptions, callback: LookupCallback) => {
    resolve(hostname, { ...options, all: true }, (err, addresses) => {
      if (err) return callback(err, []);
      const ok = (addresses as LookupAddress[]).filter((a) => isPublicAddress(a.address));
      if (ok.length === 0) return callback(blockedHost(hostname), []);
      if (options.all) return callback(null, ok);
      (callback as unknown as (e: null, a: string, f: number) => void)(
        null,
        ok[0]!.address,
        ok[0]!.family,
      );
    });
  }) as unknown as Lookup;
}
type LookupCallback = (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void;

/**
 * Real delivery: one HTTPS POST per attempt, 5 s timeout, any non-2xx answer is a failure.
 * Redirects are not followed (a 3xx is a failed attempt), so a receiver cannot bounce the request
 * elsewhere, and only public addresses are reached (literal IPs checked here, names at connect).
 */
export class FetchTransport implements WebhookTransport {
  private readonly lookup: Lookup;
  constructor(opts: { lookup?: Lookup } = {}) {
    this.lookup = opts.lookup ?? publicLookup();
  }

  async send(delivery: WebhookDelivery): Promise<void> {
    const url = new URL(delivery.url);
    if (url.protocol !== "https:") throw new Error(`webhook ${delivery.webhookId} is not https`);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host) !== 0 && !isPublicAddress(host)) throw blockedHost(host);
    await new Promise<void>((resolve, reject) => {
      const req = request(
        url,
        {
          method: "POST",
          headers: { ...delivery.headers, "content-length": Buffer.byteLength(delivery.body) },
          lookup: this.lookup,
          signal: AbortSignal.timeout(5000),
        },
        (res) => {
          res.resume();
          const status = res.statusCode ?? 0;
          if (status >= 200 && status < 300) resolve();
          else reject(new Error(`webhook ${delivery.webhookId} answered ${status}`));
        },
      );
      req.on("error", reject);
      req.end(delivery.body);
    });
  }
}
