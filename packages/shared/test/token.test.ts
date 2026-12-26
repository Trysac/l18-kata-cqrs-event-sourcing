// Demo tokens (spec domain.md §2): ES256 signature, issuer and expiry.
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_VERIFIED_TOKENS, TokenIssuer } from "#shared/token.ts";

describe("TokenIssuer", () => {
  it("verifies its own tokens and rejects tampered or foreign ones", () => {
    const issuer = new TokenIssuer();
    const token = issuer.issue("usr_1", "participant", "ann");
    expect(issuer.verify(token)).toMatchObject({ sub: "usr_1", role: "participant" });
    const [h, p, s] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(p!, "base64url").toString()), role: "organizer" }),
    ).toString("base64url");
    expect(issuer.verify(`${h}.${forged}.${s}`)).toBeNull();
    expect(issuer.verify(`${token}x`)).toBeNull();
    expect(new TokenIssuer().verify(token)).toBeNull();
    expect(issuer.verify("a.b")).toBeNull();
  });

  describe("verified-token cache", () => {
    afterEach(() => vi.useRealTimers());

    it("still rejects a tampered token after the good one was cached", () => {
      const issuer = new TokenIssuer();
      const token = issuer.issue("usr_1", "participant", "ann");
      expect(issuer.verify(token)).not.toBeNull();
      expect(issuer.verify(token)).toMatchObject({ sub: "usr_1" });
      const [h, p] = token.split(".");
      expect(issuer.verify(`${h}.${p}.${"A".repeat(86)}`)).toBeNull();
      expect(issuer.verify(`${token}x`)).toBeNull();
      expect(issuer.cachedTokens).toBe(1);
    });

    it("rejects a cached token once it expires, and forgets it", () => {
      vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
      const issuer = new TokenIssuer();
      const token = issuer.issue("usr_1", "participant", "ann", 60);
      vi.setSystemTime(new Date("2026-01-01T00:00:59Z"));
      expect(issuer.verify(token)).not.toBeNull();
      vi.setSystemTime(new Date("2026-01-01T00:01:00Z"));
      expect(issuer.verify(token)).toBeNull();
      expect(issuer.cachedTokens).toBe(0);
    });

    it("hands out claims a caller cannot change", () => {
      const issuer = new TokenIssuer();
      const claims = issuer.verify(issuer.issue("usr_1", "participant", "ann"))!;
      expect(() => Object.assign(claims, { role: "organizer" })).toThrow(TypeError);
    });

    it("keeps at most MAX_VERIFIED_TOKENS tokens, dropping the oldest", () => {
      const issuer = new TokenIssuer();
      const first = issuer.issue("usr_0", "participant", "u0");
      issuer.verify(first);
      for (let i = 1; i <= MAX_VERIFIED_TOKENS; i++) {
        issuer.verify(issuer.issue(`usr_${i}`, "participant", `u${i}`));
      }
      expect(issuer.cachedTokens).toBe(MAX_VERIFIED_TOKENS);
      expect(issuer.verify(first)).toMatchObject({ sub: "usr_0" });
    });

    it("does not keep oversized tokens", () => {
      const issuer = new TokenIssuer();
      const token = issuer.issue("usr_1", "participant", "a".repeat(2000));
      expect(issuer.verify(token)).not.toBeNull();
      expect(issuer.cachedTokens).toBe(0);
    });
  });
});
