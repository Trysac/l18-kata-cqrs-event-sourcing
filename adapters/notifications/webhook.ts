// Secondary adapter (CS3): pushes each published CloudEvent, in structured mode and HMAC-signed,
// to the webhooks that want it. The application decides the targets; this adapter only signs and
// sends. Delivery is at least once: a failed send is retried with exponential backoff (500 ms,
// 1 s, 2 s), then given up so the outbox keeps moving; receivers deduplicate by KataJam-Event-Id.
// Delivery runs off the dispatcher chain (security review m1): `notify` only resolves the targets
// and queues one delivery per target; at most `concurrency` deliveries are in flight and at most
// `maxQueued` wait, so a slow receiver never delays the next notifier (the CS5 cache erasure).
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
}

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
  /** Deliveries dropped because the queue was full. */
  dropped = 0;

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
      this.dropped += 1;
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
    for (let attempt = 0; attempt < this.attempts; attempt++) {
      if (attempt > 0) await this.sleep(this.baseDelayMs * 2 ** (attempt - 1));
      try {
        await this.transport.send(delivery);
        return;
      } catch {
        // retried below; the last failure is dropped so one dead endpoint never blocks the outbox
      }
    }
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

/**
 * Real delivery: one POST per attempt, 5 s timeout, any non-2xx answer is a failure. Redirects are
 * not followed (a 3xx is a failed attempt), so a receiver cannot bounce the request elsewhere.
 */
export class FetchTransport implements WebhookTransport {
  async send(delivery: WebhookDelivery): Promise<void> {
    const res = await fetch(delivery.url, {
      method: "POST",
      headers: delivery.headers,
      body: delivery.body,
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`webhook ${delivery.webhookId} answered ${res.status}`);
  }
}
