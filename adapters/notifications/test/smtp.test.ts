// SMTP notifier (docker-phase D2) against an in-process fake relay: the conversation, the
// rendered message, the type filter, and a refused send that is counted, not thrown.
import { createServer, type AddressInfo, type Server } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { renderMail, SmtpNotifier, smtpFromEnv } from "#adapters/notifications/smtp.ts";

const phase = {
  specversion: "1.0",
  id: "evt_000007",
  type: "dev.katajam.jams.JamPhaseChanged.v1",
  data: { jamId: "jam_1", slug: "tiny-worlds-2027", from: "running", to: "judging" },
};

function fakeRelay(opts: { rejectRcpt?: boolean } = {}) {
  const messages: string[] = [];
  const commands: string[] = [];
  const server: Server = createServer((socket) => {
    socket.setEncoding("utf8");
    let data: string | null = null;
    let buffer = "";
    socket.write("220 fake ESMTP\r\n");
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      if (data !== null) {
        const end = buffer.indexOf("\r\n.\r\n");
        if (end < 0) return;
        messages.push(buffer.slice(0, end));
        buffer = buffer.slice(end + 5);
        data = null;
        socket.write("250 queued\r\n");
      }
      let i;
      while (data === null && (i = buffer.indexOf("\r\n")) >= 0) {
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        commands.push(line);
        if (line.startsWith("EHLO")) socket.write("250-fake\r\n250 SIZE 1000000\r\n");
        else if (line.startsWith("RCPT") && opts.rejectRcpt) socket.write("550 no such user\r\n");
        else if (line === "DATA") {
          data = "";
          socket.write("354 go ahead\r\n");
        } else if (line === "QUIT") socket.end("221 bye\r\n");
        else socket.write("250 ok\r\n");
      }
    });
  });
  return new Promise<{ port: number; messages: string[]; commands: string[]; server: Server }>(
    (resolve) =>
      server.listen(0, "127.0.0.1", () =>
        resolve({ port: (server.address() as AddressInfo).port, messages, commands, server }),
      ),
  );
}

let relay: Awaited<ReturnType<typeof fakeRelay>> | null = null;
afterEach(() => {
  relay?.server.close();
  relay = null;
});

describe("SMTP notifier (D2, Mailpit)", () => {
  it("reads its settings from the environment, off by default", () => {
    expect(smtpFromEnv({})).toBeNull();
    expect(smtpFromEnv({ KATA_SMTP_HOST: "mailpit" })).toEqual({
      host: "mailpit",
      port: 1025,
      from: "katajam@l18.test",
      to: "organizers@l18.test",
    });
  });

  it("renders a plain-text message with a subject from the event, dot-stuffed", () => {
    const mail = renderMail(
      { from: "a@l18.test", to: "b@l18.test" },
      {
        ...phase,
        data: { slug: "x", note: "\n.line" },
      },
    );
    expect(mail).toContain("Subject: [KataJam] x: jams.JamPhaseChanged\r\n");
    expect(mail.split("\r\n")).not.toContain(".");
  });

  it("sends a mail for a phase change and skips other events", async () => {
    relay = await fakeRelay();
    const n = new SmtpNotifier({
      host: "127.0.0.1",
      port: relay.port,
      from: "katajam@l18.test",
      to: "organizers@l18.test",
    });
    await n.notify(phase);
    await n.notify({ ...phase, type: "dev.katajam.teams.TeamFormed.v1" });
    expect(n.sent).toBe(1);
    expect(relay.messages).toHaveLength(1);
    expect(relay.messages[0]).toContain(
      "Subject: [KataJam] tiny-worlds-2027: jams.JamPhaseChanged",
    );
    expect(relay.commands).toEqual([
      "EHLO l18.test",
      "MAIL FROM:<katajam@l18.test>",
      "RCPT TO:<organizers@l18.test>",
      "DATA",
      "QUIT",
    ]);
  });

  it("counts a refused or unreachable send instead of throwing", async () => {
    relay = await fakeRelay({ rejectRcpt: true });
    const o = { host: "127.0.0.1", port: relay.port, from: "k@l18.test", to: "o@l18.test" };
    const refused = new SmtpNotifier(o);
    await refused.notify(phase);
    expect(refused).toMatchObject({ sent: 0, failed: 1 });
    relay.server.close();
    const down = new SmtpNotifier({ ...o, port: 1, timeoutMs: 2000 });
    await down.notify(phase);
    expect(down).toMatchObject({ sent: 0, failed: 1 });
  });
});
