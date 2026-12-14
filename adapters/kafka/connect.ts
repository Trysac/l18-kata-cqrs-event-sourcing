// Real Kafka wiring (kafkajs): topic creation, producer and the consumer that feeds a projection.
import { Kafka, logLevel } from "kafkajs";
import { KafkaNotifier } from "./kafka-notifier.ts";

export const DEFAULT_TOPIC = "katajam.events";

function client(brokers: string): Kafka {
  return new Kafka({
    clientId: "l18-kata",
    brokers: brokers.split(","),
    logLevel: logLevel.NOTHING,
    retry: { retries: 8 },
  });
}

export async function connectNotifier(brokers: string, topic = DEFAULT_TOPIC) {
  const kafka = client(brokers);
  const admin = kafka.admin();
  await admin.connect();
  await admin.createTopics({ topics: [{ topic, numPartitions: 1 }] });
  await admin.disconnect();
  const producer = kafka.producer();
  await producer.connect();
  return { notifier: new KafkaNotifier(producer, topic), close: () => producer.disconnect() };
}

/** Anything that folds one published CloudEvent into a read side (structural, no adapter import). */
export interface EventSink {
  apply(event: Record<string, unknown>): Promise<unknown>;
}

/** Consumes the topic from the beginning and applies each event to the projection. */
export async function startProjectionConsumer(
  brokers: string,
  projection: EventSink,
  groupId: string,
  topic = DEFAULT_TOPIC,
) {
  const consumer = client(brokers).consumer({ groupId });
  await consumer.connect();
  await consumer.subscribe({ topic, fromBeginning: true });
  await consumer.run({
    eachMessage: async ({ message }) => {
      await projection.apply(JSON.parse(message.value!.toString()) as Record<string, unknown>);
    },
  });
  return { close: () => consumer.disconnect() };
}
