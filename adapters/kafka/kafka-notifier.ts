// Publishes the integration CloudEvents to a Kafka-compatible topic (Redpanda in the Docker
// phase, ADR-0021). One partition keeps the global order; the key is the CloudEvent subject.
// Delivery is at least once (the dispatcher retries a failed send); consumers dedupe by `id`.
import type { Notifier } from "#application/ports.ts";

export interface ProducerLike {
  send(record: {
    topic: string;
    messages: { key: string; value: string; headers: Record<string, string> }[];
  }): Promise<unknown>;
}

export class KafkaNotifier implements Notifier {
  private readonly producer: ProducerLike;
  private readonly topic: string;
  constructor(producer: ProducerLike, topic = "katajam.events") {
    this.producer = producer;
    this.topic = topic;
  }
  async notify(event: Record<string, unknown>): Promise<void> {
    await this.producer.send({
      topic: this.topic,
      messages: [
        {
          key: String(event.subject),
          value: JSON.stringify(event),
          headers: { ce_id: String(event.id), ce_type: String(event.type) },
        },
      ],
    });
  }
}
