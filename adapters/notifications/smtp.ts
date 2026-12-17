// E-mail notifications over plain SMTP (docker-phase D2: Mailpit in the compose stack). A minimal
// client on node:net, enough for a local relay without auth or TLS: EHLO, MAIL, RCPT, DATA, QUIT.
// Mail is best effort: a failed send is logged and counted, never blocks the integration feed
// (the dispatcher would otherwise retry every other notifier with it).
import { connect, type Socket } from "node:net";
import type { Notifier } from "#application/ports.ts";

export interface SmtpOptions {
  host: string;
  port: number;
  from: string;
  to: string;
  /** CloudEvent types that send a mail (default MAILED_TYPES). */
  types?: readonly string[];
  timeoutMs?: number;
}

export const MAILED_TYPES = [
  "dev.katajam.jams.JamPhaseChanged.v1",
  "dev.katajam.results.ResultsPublished.v1",
] as const;

const ADDRESS = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+$/;

export function smtpFromEnv(env: Record<string, string | undefined>): SmtpOptions | null {
  const host = env.KATA_SMTP_HOST;
  if (!host) return null;
  return {
    host,
    port: Number(env.KATA_SMTP_PORT ?? 1025),
    from: env.KATA_SMTP_FROM ?? "katajam@l18.test",
    to: env.KATA_SMTP_TO ?? "organizers@l18.test",
  };
}

/** RFC 5322 message with CRLF line ends and dot-stuffing. */
export function renderMail(o: { from: string; to: string }, event: Record<string, unknown>) {
  const data = (event.data ?? {}) as { slug?: string };
  const short = String(event.type ?? "event")
    .replace(/^dev\.katajam\./, "")
    .replace(/\.v1$/, "");
  const subject = `[KataJam] ${data.slug ?? "jam"}: ${short}`.replace(/[\r\n]/g, " ");
  const body = JSON.stringify(event, null, 2)
    .split("\n")
    .map((l) => (l.startsWith(".") ? `.${l}` : l));
  return [
    `From: ${o.from}`,
    `To: ${o.to}`,
    `Subject: ${subject}`,
    `Message-ID: <${String(event.id ?? "evt")}@l18.test>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    ...body,
  ].join("\r\n");
}

class Conversation {
  private buffer = "";
  private waiting: ((line: string) => void) | null = null;
  private failure: Error | null = null;
  private readonly lines: string[] = [];
  private readonly socket: Socket;

  constructor(socket: Socket) {
    this.socket = socket;
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      this.buffer += chunk;
      let i;
      while ((i = this.buffer.indexOf("\r\n")) >= 0) {
        const line = this.buffer.slice(0, i);
        this.buffer = this.buffer.slice(i + 2);
        // multi-line replies ("250-...") end with "250 ..."
        if (/^\d{3}-/.test(line)) continue;
        this.lines.push(line);
        this.flush();
      }
    });
    socket.on("error", (e) => {
      this.failure = e;
      this.flush();
    });
  }

  private flush() {
    const waiter = this.waiting;
    if (!waiter) return;
    const line = this.failure ? "" : this.lines.shift();
    if (line === undefined) return;
    this.waiting = null;
    waiter(line);
  }

  async expect(code: number): Promise<void> {
    const line = await new Promise<string>((resolve) => {
      this.waiting = resolve;
      this.flush();
    });
    if (this.failure) throw this.failure;
    if (!line.startsWith(String(code))) throw new Error(`SMTP: expected ${code}, got "${line}"`);
  }

  async send(command: string, code: number): Promise<void> {
    this.socket.write(`${command}\r\n`);
    await this.expect(code);
  }
}

export async function sendMail(o: SmtpOptions, message: string): Promise<void> {
  if (!ADDRESS.test(o.from) || !ADDRESS.test(o.to)) throw new Error("SMTP: invalid address");
  const socket = connect({ host: o.host, port: o.port });
  socket.setTimeout(o.timeoutMs ?? 5000, () => socket.destroy(new Error("SMTP: timeout")));
  const c = new Conversation(socket);
  try {
    await c.expect(220);
    await c.send("EHLO l18.test", 250);
    await c.send(`MAIL FROM:<${o.from}>`, 250);
    await c.send(`RCPT TO:<${o.to}>`, 250);
    await c.send("DATA", 354);
    await c.send(`${message}\r\n.`, 250);
    await c.send("QUIT", 221);
  } finally {
    socket.destroy();
  }
}

export class SmtpNotifier implements Notifier {
  sent = 0;
  failed = 0;
  private readonly o: SmtpOptions;
  private readonly types: ReadonlySet<string>;

  constructor(o: SmtpOptions) {
    this.o = o;
    this.types = new Set(o.types ?? MAILED_TYPES);
  }

  async notify(event: Record<string, unknown>): Promise<void> {
    if (!this.types.has(String(event.type))) return;
    try {
      await sendMail(this.o, renderMail(this.o, event));
      this.sent++;
    } catch (e) {
      this.failed++;
      console.error("smtp notification failed", (e as Error).message);
    }
  }
}
