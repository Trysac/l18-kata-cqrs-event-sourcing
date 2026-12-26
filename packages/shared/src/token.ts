// Demo token issuer: JWT ES256, ephemeral P-256 key per start-up and per test reset (spec domain.md §2).
import { createHash, generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";

export interface Claims {
  iss: string;
  sub: string;
  role: string;
  handle: string;
  iat: number;
  exp: number;
}

/** Verified tokens kept per issuer; the oldest one leaves first. */
export const MAX_VERIFIED_TOKENS = 10_000;
/** Longer tokens are verified every time, so the cache stays within ~20 MB. */
const MAX_CACHED_TOKEN_LENGTH = 1024;

const b64url = (buf: Buffer | string) => Buffer.from(buf).toString("base64url");

export class TokenIssuer {
  readonly kid: string;
  private readonly privateKey: KeyObject;
  private readonly publicJwk: Record<string, string>;
  /** Exact token text -> its claims, only after a valid signature. A new issuer starts empty. */
  private readonly verified = new Map<string, Readonly<Claims>>();

  constructor() {
    const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
    this.privateKey = privateKey;
    const jwk = publicKey.export({ format: "jwk" }) as Record<string, string>;
    // RFC 7638 thumbprint (members in lexicographic order) as key id.
    const thumb = JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y });
    this.kid = createHash("sha256").update(thumb).digest("base64url").slice(0, 16);
    this.publicJwk = {
      kty: "EC",
      crv: "P-256",
      x: jwk.x!,
      y: jwk.y!,
      kid: this.kid,
      alg: "ES256",
      use: "sig",
    };
  }

  jwks(): { keys: Record<string, string>[] } {
    return { keys: [this.publicJwk] };
  }

  issue(sub: string, role: string, handle: string, ttlSeconds = 3600): string {
    const iat = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: "ES256", typ: "JWT", kid: this.kid }));
    const payload = b64url(
      JSON.stringify({ iss: "katajam", sub, role, handle, iat, exp: iat + ttlSeconds }),
    );
    const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
      key: this.privateKey,
      dsaEncoding: "ieee-p1363",
    });
    return `${header}.${payload}.${b64url(signature)}`;
  }

  /** How many verified tokens are cached now. */
  get cachedTokens(): number {
    return this.verified.size;
  }

  /**
   * Returns the claims of a valid token, or null. `exp` uses the wall clock (domain.md §2) and is
   * checked on every call; only the signature check is skipped for a token already verified.
   */
  verify(token: string): Readonly<Claims> | null {
    const known = this.verified.get(token);
    if (known) {
      if (known.exp > Math.floor(Date.now() / 1000)) return known;
      this.verified.delete(token);
      return null;
    }
    const claims = this.verifySignature(token);
    if (claims && token.length <= MAX_CACHED_TOKEN_LENGTH) {
      if (this.verified.size >= MAX_VERIFIED_TOKENS) {
        this.verified.delete(this.verified.keys().next().value!);
      }
      this.verified.set(token, claims);
    }
    return claims;
  }

  private verifySignature(token: string): Readonly<Claims> | null {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [h, p, s] = parts as [string, string, string];
    try {
      const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as Record<
        string,
        unknown
      >;
      if (header.alg !== "ES256" || header.typ !== "JWT" || header.kid !== this.kid) return null;
      const okSig = verify(
        "sha256",
        Buffer.from(`${h}.${p}`),
        { key: this.privateKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(s, "base64url"),
      );
      if (!okSig) return null;
      const claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as Claims;
      if (
        claims.iss !== "katajam" ||
        typeof claims.sub !== "string" ||
        typeof claims.exp !== "number"
      ) {
        return null;
      }
      if (claims.exp <= Math.floor(Date.now() / 1000)) return null;
      return Object.freeze(claims);
    } catch {
      return null;
    }
  }
}
