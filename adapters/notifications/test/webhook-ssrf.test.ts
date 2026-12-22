// T17 S1: the real webhook transport never connects to loopback, private, link-local or other
// non-public addresses, whether the URL names an IP or a host that resolves to one (no network).
import type { LookupAddress } from "node:dns";
import { describe, expect, it } from "vitest";
import type { WebhookDelivery } from "#shared/webhook-signature.ts";
import { FetchTransport, isPublicAddress, publicLookup } from "#adapters/notifications/webhook.ts";

const delivery = (url: string): WebhookDelivery => ({
  id: "dlv_000001",
  webhookId: "whk_1",
  url,
  headers: { "content-type": "application/cloudevents+json" },
  body: "{}",
  at: "2027-03-08T12:00:00Z",
});

/** A resolver that answers every name with the given addresses. */
const resolver =
  (addresses: LookupAddress[]) =>
  (_host: string, _opts: unknown, cb: (e: null, a: LookupAddress[]) => void) =>
    cb(null, addresses);

describe("webhook SSRF guard (T17 S1)", () => {
  it.each([
    ["127.0.0.1", false],
    ["10.1.2.3", false],
    ["172.20.0.1", false],
    ["192.168.1.10", false],
    ["169.254.169.254", false],
    ["100.64.0.1", false],
    ["0.0.0.0", false],
    ["224.0.0.1", false],
    ["::1", false],
    ["::", false],
    ["fe80::1", false],
    ["fd00::1", false],
    ["::ffff:127.0.0.1", false],
    ["not-an-ip", false],
    ["93.184.215.14", true],
    ["8.8.8.8", true],
    ["2606:4700:4700::1111", true],
  ])("%s is public: %s", (ip, expected) => {
    expect(isPublicAddress(ip)).toBe(expected);
  });

  it("refuses a literal internal IP before any connection", async () => {
    const t = new FetchTransport();
    for (const url of ["https://127.0.0.1/hook", "https://[::1]/hook", "https://10.0.0.8:8443/x"]) {
      await expect(t.send(delivery(url))).rejects.toMatchObject({ code: "EBLOCKED" });
    }
    await expect(t.send(delivery("http://hooks.example.test/"))).rejects.toThrow(/not https/);
  });

  it("refuses a name that resolves only to internal addresses", async () => {
    const lookup = publicLookup(
      resolver([
        { address: "10.0.0.5", family: 4 },
        { address: "fd00::5", family: 6 },
      ]) as never,
    );
    const t = new FetchTransport({ lookup });
    await expect(t.send(delivery("https://rebind.example.test/hook"))).rejects.toMatchObject({
      code: "EBLOCKED",
    });
  });

  it("keeps only the public addresses of a mixed answer", async () => {
    const lookup = publicLookup(
      resolver([
        { address: "127.0.0.1", family: 4 },
        { address: "93.184.215.14", family: 4 },
      ]) as never,
    );
    const all = await new Promise<LookupAddress[]>((resolve, reject) =>
      (
        lookup as unknown as (
          h: string,
          o: object,
          cb: (e: Error | null, a: LookupAddress[]) => void,
        ) => void
      )("mixed.example.test", { all: true }, (e, a) => (e ? reject(e) : resolve(a))),
    );
    expect(all).toEqual([{ address: "93.184.215.14", family: 4 }]);
    const one = await new Promise<string>((resolve, reject) =>
      (
        lookup as unknown as (
          h: string,
          o: object,
          cb: (e: Error | null, a: string) => void,
        ) => void
      )("mixed.example.test", {}, (e, a) => (e ? reject(e) : resolve(a))),
    );
    expect(one).toBe("93.184.215.14");
  });
});
