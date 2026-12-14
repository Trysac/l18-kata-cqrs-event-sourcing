// Durable dispatcher cursor in Redis (closes ADR-0012's "a restart skips undelivered events" for
// the integration feed; docker-phase D5). The dispatcher saves after every delivered event, so a
// restart resumes after the last one: at least once across restarts.

export interface CursorKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<unknown>;
}

export class RedisCursor {
  private readonly kv: CursorKv;
  private readonly key: string;
  constructor(kv: CursorKv, key = "l18:dispatch:cursor") {
    this.kv = kv;
    this.key = key;
  }
  async load(): Promise<number | null> {
    const v = await this.kv.get(this.key);
    return v === null ? null : Number(v);
  }
  async save(seq: number): Promise<void> {
    await this.kv.set(this.key, String(seq));
  }
}
