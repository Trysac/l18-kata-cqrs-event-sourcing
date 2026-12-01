// CS3 webhook signature, shared by both implementations (technical platform, ADR-0007):
// `KataJam-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`.
import { createHmac } from "node:crypto";

export function signWebhook(secret: string, unixSeconds: number, body: string): string {
  const mac = createHmac("sha256", secret).update(`${unixSeconds}.${body}`).digest("hex");
  return `t=${unixSeconds},v1=${mac}`;
}

/** One delivery as captured in test mode (`GET /__test__/webhook-deliveries`). */
export interface WebhookDelivery {
  id: string;
  webhookId: string;
  url: string;
  headers: Record<string, string>;
  body: string;
  at: string;
}

/** Lower-case headers of the structured-mode request carrying one CloudEvent (`body`: exact bytes). */
export function webhookHeaders(
  secret: string,
  event: { id: string; time: string },
  body: string,
): Record<string, string> {
  const t = Math.floor(Date.parse(event.time) / 1000);
  return {
    "content-type": "application/cloudevents+json",
    "katajam-signature": signWebhook(secret, t, body),
    "katajam-event-id": event.id,
  };
}
