// Demo tokens (spec domain.md §2): ES256 signature, issuer and expiry.
import { describe, expect, it } from "vitest";
import { TokenIssuer } from "#shared/token.ts";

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
});
