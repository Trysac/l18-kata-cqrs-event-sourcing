// Driven adapter (ADR-0006, ADR-0017): the `participant_keys` table in process memory. Each
// participant gets a random AES-256 data key, kept only wrapped (AES-256-GCM) by the master key the
// server generates at boot. Erasure drops the wrapped key and keeps `erased_at`, so every envelope
// sealed under it opens to `[erased]` from then on.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ERASED, type Envelope, type PersonalDataVault } from "#application/ports.ts";

export { ERASED, type Envelope };

export type KeyRow = {
  kid: string;
  participantId: string;
  /** base64(iv | tag | ciphertext) of the data key under the master key; null once erased. */
  wrapped: string | null;
  erasedAt: string | null;
};

const ALG = "aes-256-gcm";
/** Full 16-byte GCM tags only: a truncated tag is refused, not verified (forgery guard). */
const TAG_BYTES = 16;

function gcmSeal(key: Buffer, iv: Buffer, plaintext: Buffer, aad: string) {
  const c = createCipheriv(ALG, key, iv, { authTagLength: TAG_BYTES });
  c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plaintext), c.final()]);
  return { ct, tag: c.getAuthTag() };
}

function gcmOpen(key: Buffer, iv: Buffer, ct: Buffer, tag: Buffer, aad: string): Buffer {
  const d = createDecipheriv(ALG, key, iv, { authTagLength: TAG_BYTES });
  d.setAAD(Buffer.from(aad));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

export class KeyVault implements PersonalDataVault {
  private readonly master: Buffer;
  private readonly random: (size: number) => Buffer;
  private readonly byParticipant = new Map<string, KeyRow>();
  private readonly byKid = new Map<string, KeyRow>();

  constructor(opts: { masterKey: Buffer; random?: (size: number) => Buffer }) {
    if (opts.masterKey.length !== 32) throw new Error("the master key must be 32 bytes");
    this.master = Buffer.from(opts.masterKey);
    this.random = opts.random ?? randomBytes;
  }

  seal(participantId: string, plaintext: string): Envelope {
    const row = this.byParticipant.get(participantId) ?? this.create(participantId);
    if (row.wrapped === null) throw new Error(`personal data of ${participantId} was erased`);
    // the nonce is always fresh randomness, whatever `random` the kid generator uses
    const iv = randomBytes(12);
    const { ct, tag } = gcmSeal(this.unwrap(row), iv, Buffer.from(plaintext, "utf8"), row.kid);
    return {
      enc: "v1",
      kid: row.kid,
      iv: iv.toString("base64"),
      ct: ct.toString("base64"),
      tag: tag.toString("base64"),
    };
  }

  open(e: Envelope): string {
    const row = this.byKid.get(e.kid);
    if (!row || row.wrapped === null) return ERASED;
    const b = (s: string) => Buffer.from(s, "base64");
    return gcmOpen(this.unwrap(row), b(e.iv), b(e.ct), b(e.tag), e.kid).toString("utf8");
  }

  isErased(e: Envelope): boolean {
    const row = this.byKid.get(e.kid);
    return !row || row.wrapped === null;
  }

  erase(participantId: string, at: string): void {
    const row = this.byParticipant.get(participantId) ?? this.create(participantId);
    row.wrapped = null;
    row.erasedAt ??= at;
  }

  /** The `participant_keys` table: wrapped keys and tombstones, never the master or a data key. */
  rows(): KeyRow[] {
    return [...this.byParticipant.values()].map((r) => ({ ...r }));
  }

  private create(participantId: string): KeyRow {
    const kid = `pk_${this.random(8).toString("hex")}`;
    const iv = randomBytes(12);
    const { ct, tag } = gcmSeal(this.master, iv, randomBytes(32), kid);
    const row: KeyRow = {
      kid,
      participantId,
      wrapped: Buffer.concat([iv, tag, ct]).toString("base64"),
      erasedAt: null,
    };
    this.byParticipant.set(participantId, row);
    this.byKid.set(kid, row);
    return row;
  }

  private unwrap(row: KeyRow): Buffer {
    const raw = Buffer.from(row.wrapped!, "base64");
    return gcmOpen(
      this.master,
      raw.subarray(0, 12),
      raw.subarray(12 + TAG_BYTES),
      raw.subarray(12, 12 + TAG_BYTES),
      row.kid,
    );
  }
}
