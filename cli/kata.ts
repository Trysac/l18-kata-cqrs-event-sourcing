// `pnpm kata <command>` (SPEC §2): event-log tooling. Prints one JSON document on stdout.
//   pnpm kata es:rebuild <projection> [--data <dir> | --seed]
//   pnpm kata es:replay --to <position> [--data <dir> | --seed]
//   pnpm kata es:inspect <streamId> [--data <dir> | --seed]
// Exit codes: 0 ok, 1 the command failed, 2 usage error.
import { inspect, rebuild, replay } from "./commands.ts";
import { openCliStore, UsageError, type CliStore, type StoreSource } from "./store.ts";

export interface Io {
  out(line: string): void;
  err(line: string): void;
}
export type Opener = (src: StoreSource) => Promise<CliStore>;

const USAGE = [
  "usage: kata <command> [--data <dir> | --seed]",
  "  es:rebuild <projection>   rebuild one projection from position 0",
  "  es:replay --to <position> state of the jams at a global position",
  "  es:inspect <streamId>     events of one stream",
].join("\n");

interface Parsed {
  command: string | undefined;
  args: string[];
  flags: Map<string, string | true>;
}

function parse(argv: string[]): Parsed {
  const args: string[] = [];
  const flags = new Map<string, string | true>();
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--seed") flags.set("seed", true);
    else if (a === "--data" || a === "--to" || a === "--port") {
      const v = argv[++i];
      if (v === undefined) throw new UsageError(`${a} needs a value`);
      flags.set(a.slice(2), v);
    } else if (a.startsWith("--")) throw new UsageError(`unknown option ${a}`);
    else args.push(a);
  }
  return { command: args.shift(), args, flags };
}

function integer(flag: string, v: string | true | undefined): number {
  if (typeof v !== "string" || !/^-?\d+$/.test(v))
    throw new UsageError(`--${flag} needs an integer`);
  return Number(v);
}

export async function run(argv: string[], io: Io, open: Opener = openCliStore): Promise<number> {
  let p: Parsed;
  let job: (store: CliStore["store"]) => Promise<unknown>;
  try {
    p = parse(argv);
    const arg = p.args[0];
    switch (p.command) {
      case "es:rebuild":
        if (arg === undefined) throw new UsageError("es:rebuild needs a projection");
        job = (s) => rebuild(s, arg);
        break;
      case "es:replay": {
        const to = integer("to", p.flags.get("to"));
        job = (s) => replay(s, to);
        break;
      }
      case "es:inspect":
        if (arg === undefined) throw new UsageError("es:inspect needs a stream id");
        job = (s) => inspect(s, arg);
        break;
      default:
        throw new UsageError(
          p.command === undefined ? "missing command" : `unknown command ${p.command}`,
        );
    }
  } catch (e) {
    io.err(`${(e as Error).message}\n${USAGE}`);
    return 2;
  }
  let handle: CliStore | undefined;
  try {
    const data = p.flags.get("data");
    const port = p.flags.get("port");
    handle = await open({
      data: typeof data === "string" ? data : undefined,
      seed: p.flags.get("seed") === true,
      port: port === undefined ? undefined : integer("port", port),
    });
    io.out(JSON.stringify(await job(handle.store), null, 2));
    return 0;
  } catch (e) {
    io.err((e as Error).message);
    return e instanceof UsageError ? 2 : 1;
  } finally {
    await handle?.close();
  }
}

if (import.meta.main) {
  process.exitCode = await run(process.argv.slice(2), {
    out: (l) => process.stdout.write(`${l}\n`),
    err: (l) => process.stderr.write(`${l}\n`),
  });
}
