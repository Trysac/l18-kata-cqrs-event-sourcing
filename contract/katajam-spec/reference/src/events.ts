// In-process event log (CloudEvents 1.0, structured mode) and CS3 webhook capture.
import { createHmac, randomBytes } from "node:crypto";

export interface CloudEvent {
  specversion: "1.0";
  id: string;
  source: string;
  type: string;
  subject: string;
  time: string;
  datacontenttype: "application/json";
  traceparent?: string;
  data: Record<string, unknown>;
}

export interface Webhook {
  id: string;
  jamSlug: string;
  url: string;
  eventTypes: string[];
  secret: string;
  createdAt: string;
}

export interface Delivery {
  id: string;
  webhookId: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  at: string;
}

/** `t=<unix>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>` (change-scenarios/CS3). */
export function signWebhook(secret: string, unixSeconds: number, body: string): string {
  const mac = createHmac("sha256", secret).update(`${unixSeconds}.${body}`).digest("hex");
  return `t=${unixSeconds},v1=${mac}`;
}

export const generateSecret = () => randomBytes(32).toString("hex");

export class EventLog {
  private seq = 0;
  private readonly entries: { seq: number; event: CloudEvent }[] = [];
  readonly webhooks: Webhook[] = [];
  readonly deliveries: Delivery[] = [];

  emit(
    context: string,
    name: string,
    subject: string,
    data: Record<string, unknown>,
    time: string,
    traceparent?: string,
  ): CloudEvent {
    this.seq += 1;
    const event: CloudEvent = {
      specversion: "1.0",
      id: `evt_${String(this.seq).padStart(6, "0")}`,
      source: `/katajam/${context}`,
      type: `dev.katajam.${context}.${name}.v1`,
      subject,
      time,
      datacontenttype: "application/json",
      ...(traceparent ? { traceparent } : {}),
      data,
    };
    this.entries.push({ seq: this.seq, event });
    this.deliver(event);
    return event;
  }

  after(seq: number) {
    return this.entries.filter((e) => e.seq > seq);
  }

  private deliver(event: CloudEvent): void {
    const slug = (event.data.slug ?? event.data.jamSlug) as string | undefined;
    if (!slug) return;
    for (const w of this.webhooks) {
      if (w.jamSlug !== slug || !w.eventTypes.includes(event.type)) continue;
      const body = JSON.stringify(event);
      const t = Math.floor(Date.parse(event.time) / 1000);
      this.deliveries.push({
        id: `dlv_${String(this.deliveries.length + 1).padStart(6, "0")}`,
        webhookId: w.id,
        url: w.url,
        headers: {
          "content-type": "application/cloudevents+json",
          "katajam-signature": signWebhook(w.secret, t, body),
          "katajam-event-id": event.id,
        },
        body,
        at: event.time,
      });
    }
  }
}
