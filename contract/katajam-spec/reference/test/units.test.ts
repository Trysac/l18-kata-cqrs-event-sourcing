import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { TokenIssuer } from "../src/auth.ts";
import { Clock, DEFAULT_TEST_CLOCK, iso, isTimeZone, parseInstant } from "../src/clock.ts";
import { coverSvg } from "../src/cover.ts";
import { EventLog, signWebhook } from "../src/events.ts";
import { problemBody, problemCodes, Problem } from "../src/problems.ts";

const root = join(import.meta.dirname, "..", "..");

describe("Clock", () => {
  it("starts at the fixed test instant and moves only when told", () => {
    const c = new Clock(DEFAULT_TEST_CLOCK);
    expect(iso(c.now())).toBe("2027-03-01T12:00:00Z");
    c.advance("P1DT2H30M15S");
    expect(iso(c.now())).toBe("2027-03-02T14:30:15Z");
    c.set("2027-04-01T08:00:00-05:00");
    expect(iso(c.now())).toBe("2027-04-01T13:00:00Z");
    c.reset();
    expect(iso(c.now())).toBe(DEFAULT_TEST_CLOCK);
  });

  it("rejects calendar units and negative durations", () => {
    const c = new Clock(DEFAULT_TEST_CLOCK);
    expect(() => c.advance("P1M")).toThrow(RangeError);
    expect(() => c.advance("-PT1H")).toThrow(RangeError);
  });

  it("follows the system clock without a fixed instant", () => {
    const c = new Clock(null);
    expect(Math.abs(c.now().epochMilliseconds - Date.now())).toBeLessThan(1000);
  });

  it("validates instants and IANA zones", () => {
    expect(parseInstant("2027-03-01T12:00:00Z")).not.toBeNull();
    expect(parseInstant("yesterday")).toBeNull();
    expect(isTimeZone("America/Lima")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
  });
});

describe("TokenIssuer (ES256)", () => {
  const issuer = new TokenIssuer();

  it("issues tokens it can verify and publishes a matching JWKS key", () => {
    const token = issuer.issue("usr_1", "judge", "jude");
    const claims = issuer.verify(token);
    expect(claims).toMatchObject({ iss: "katajam", sub: "usr_1", role: "judge", handle: "jude" });
    expect(claims!.exp - claims!.iat).toBe(3600);
    const header = JSON.parse(Buffer.from(token.split(".")[0]!, "base64url").toString());
    expect(header).toEqual({ alg: "ES256", typ: "JWT", kid: issuer.kid });
    expect(issuer.jwks().keys[0]).toMatchObject({
      kty: "EC",
      crv: "P-256",
      alg: "ES256",
      kid: issuer.kid,
    });
  });

  it("rejects tampered, foreign, expired and malformed tokens", () => {
    const token = issuer.issue("usr_1", "judge", "jude");
    const [h, , s] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({
        iss: "katajam",
        sub: "usr_2",
        role: "organizer",
        handle: "x",
        iat: 0,
        exp: 9e9,
      }),
    ).toString("base64url");
    expect(issuer.verify(`${h}.${forged}.${s}`)).toBeNull();
    expect(new TokenIssuer().verify(token)).toBeNull();
    expect(issuer.verify(issuer.issue("usr_1", "judge", "jude", -1))).toBeNull();
    expect(issuer.verify("a.b")).toBeNull();
    expect(issuer.verify("!!.!!.!!")).toBeNull();
  });
});

describe("CS3 webhook signature", () => {
  it("reproduces the published test vector (change-scenarios/CS3/issue.md)", () => {
    const body =
      '{"specversion":"1.0","id":"evt_000001","type":"dev.katajam.jams.JamPhaseChanged.v1"}';
    expect(signWebhook("whsec-katajam-test-vector-000000000000", 1804507200, body)).toBe(
      "t=1804507200,v1=0369240653e991a968b069ab85937347a239367248c7ffa9060de2eaca644adc",
    );
  });

  it("captures one signed delivery per matching subscription only", () => {
    const log = new EventLog();
    log.webhooks.push({
      id: "w1",
      jamSlug: "jam-a",
      url: "https://h.example.test",
      eventTypes: ["dev.katajam.jams.JamPhaseChanged.v1"],
      secret: "s".repeat(32),
      createdAt: "",
    });
    log.emit("jams", "JamPhaseChanged", "j1", { slug: "jam-a" }, "2027-03-01T12:00:00Z");
    log.emit("jams", "ThemeRevealed", "j1", { slug: "jam-a" }, "2027-03-01T12:00:00Z");
    log.emit("jams", "JamPhaseChanged", "j2", { slug: "jam-b" }, "2027-03-01T12:00:00Z");
    log.emit("teams", "ParticipantDeleted", "u1", { participantId: "u1" }, "2027-03-01T12:00:00Z");
    expect(log.deliveries).toHaveLength(1);
    const d = log.deliveries[0]!;
    expect(d.headers["katajam-signature"]).toBe(signWebhook("s".repeat(32), 1803902400, d.body));
    expect(JSON.parse(d.body).id).toBe(d.headers["katajam-event-id"]);
  });
});

describe("cover SVG", () => {
  it("is deterministic per title and differs between titles", () => {
    expect(coverSvg("Fox Trot")).toBe(coverSvg("Fox Trot"));
    expect(coverSvg("Fox Trot")).not.toBe(coverSvg("Owl Night"));
    expect(coverSvg("Fox Trot")).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  });
});

describe("problem catalog", () => {
  it("the oracle knows exactly the codes of openapi/problems.yaml", () => {
    const catalog = parse(readFileSync(join(root, "openapi", "problems.yaml"), "utf8")) as {
      problems: { code: string; title: string }[];
    };
    const codes = problemCodes();
    expect(Object.keys(codes).sort()).toEqual(catalog.problems.map((p) => p.code).sort());
    for (const p of catalog.problems) expect(codes[p.code]).toBe(p.title);
  });

  it("renders RFC 9457 bodies", () => {
    const body = problemBody(
      new Problem(409, "team-full", "full", [{ pointer: "/x", detail: "d" }]),
      "/api/v1/teams/1",
    );
    expect(body).toEqual({
      type: "https://katajam.example/problems/team-full",
      title: "The team reached the maximum size of the jam",
      status: 409,
      detail: "full",
      instance: "/api/v1/teams/1",
      code: "team-full",
      errors: [{ pointer: "/x", detail: "d" }],
    });
  });
});
