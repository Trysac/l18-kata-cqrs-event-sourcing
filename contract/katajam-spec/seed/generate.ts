// Deterministic seed generator (faker seed 2027) -> seed/snapshot/katajam-seed-v1.ndjson.
// Every kata loads the same bytes, through the API (seed/load-via-api.ts) or natively, and
// proves it with GET /__test__/fingerprint against the `meta.expectedFingerprint` record.
//   node seed/generate.ts [--check]   (--check fails if the committed snapshot differs)
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname } from "node:path";
import { faker } from "@faker-js/faker";
import { SNAPSHOT } from "./generate-paths.ts";

export const SEED = 2027;

type Rec = Record<string, unknown> & { kind: string };
const out: Rec[] = [];
const push = (r: Rec) => out.push(r);

faker.seed(SEED);
const pick = <T>(xs: readonly T[]): T => xs[faker.number.int({ min: 0, max: xs.length - 1 })]!;
const shuffle = <T>(xs: T[]): T[] => faker.helpers.shuffle(xs);
const at = (iso: string, plusMinutes = 0) =>
  new Date(Date.parse(iso) + plusMinutes * 60_000).toISOString().replace(/\.000Z$/, "Z");

// ---------------------------------------------------------------- users (415)
const used = new Set<string>();
function handle(prefix: string): string {
  for (;;) {
    const base = faker.internet
      .username()
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 24);
    const h = `${prefix}${base}`.slice(0, 32).replace(/-$/, "");
    if (/^[a-z0-9][a-z0-9-]{2,31}$/.test(h) && !used.has(h)) {
      used.add(h);
      return h;
    }
  }
}
const organizers = ["olga", "omar", "oriana"].map((n) => ({
  ref: `org-${n}`,
  role: "organizer",
  handle: `seed-${n}`,
}));
const judges = Array.from({ length: 12 }, (_, i) => ({
  ref: `judge-${String(i + 1).padStart(2, "0")}`,
  role: "judge",
  handle: handle("j-"),
  judgeType: i < 4 ? "guest" : "staff",
}));
const participants = Array.from({ length: 400 }, (_, i) => ({
  ref: `p-${String(i + 1).padStart(3, "0")}`,
  role: "participant",
  handle: handle(""),
}));
for (const u of [...organizers, ...judges, ...participants]) {
  push({ kind: "user", ...u, email: `${u.handle}@example.test` });
}

// ---------------------------------------------------------------- jams (3)
const criteria = [
  { key: "fun", name: "Fun", weight: 3 },
  { key: "graphics", name: "Graphics", weight: 2 },
  { key: "audio", name: "Audio", weight: 1 },
  { key: "theme", name: "Theme fit", weight: 2 },
];
interface JamPlan {
  ref: string;
  organizer: string;
  body: Record<string, unknown>;
  teams: number;
  submissions: number;
  rejected: number;
  late: number;
}
const jams: JamPlan[] = [
  {
    ref: "jam-results",
    organizer: "org-olga",
    body: {
      slug: "winter-echoes-2027",
      title: "Winter Echoes Jam 2027",
      theme: "Echoes",
      timeZone: "America/Lima",
      aiPolicy: "allowed",
      maxTeamSize: 4,
      criteria,
      schedule: {
        startsAt: "2027-03-03T00:00:00Z",
        submissionDeadline: "2027-03-05T00:00:00Z",
        judgingEndsAt: "2027-03-10T00:00:00Z",
      },
    },
    teams: 40,
    submissions: 37,
    rejected: 0,
    late: 6,
  },
  {
    ref: "jam-judging",
    organizer: "org-omar",
    body: {
      slug: "tiny-worlds-2027",
      title: "Tiny Worlds Jam 2027",
      theme: "Small but alive",
      timeZone: "Europe/Madrid",
      aiPolicy: "disclosed",
      maxTeamSize: 4,
      criteria,
      schedule: {
        startsAt: "2027-03-09T00:00:00Z",
        submissionDeadline: "2027-03-12T00:00:00Z",
        judgingEndsAt: "2027-03-25T00:00:00Z",
      },
    },
    teams: 40,
    submissions: 38,
    rejected: 0,
    late: 6,
  },
  {
    ref: "jam-running",
    organizer: "org-oriana",
    body: {
      slug: "handmade-spring-2027",
      title: "Handmade Spring Jam 2027",
      theme: "Made by hand",
      timeZone: "America/Toronto",
      aiPolicy: "forbidden",
      maxTeamSize: 4,
      criteria,
      schedule: {
        startsAt: "2027-03-19T00:00:00Z",
        submissionDeadline: "2027-03-22T00:00:00Z",
        judgingEndsAt: "2027-03-30T00:00:00Z",
      },
    },
    teams: 40,
    submissions: 35,
    rejected: 9,
    late: 0,
  },
];
const CREATED_AT = "2027-03-01T12:00:00Z";
const FINAL_CLOCK = "2027-03-20T12:00:00Z";
for (const j of jams)
  push({ kind: "jam", ref: j.ref, organizer: j.organizer, at: CREATED_AT, body: j.body });
for (const j of jams) push({ kind: "transition", jam: j.ref, to: "registration", at: CREATED_AT });

// ---------------------------------------------------------------- teams (120) and members (400)
const pool = shuffle(participants.map((p) => p.ref));
const sizes: number[] = [];
// 120 teams holding exactly 400 participants: 40 teams of 4, 80 teams of 3
for (let i = 0; i < 120; i++) sizes.push(i % 3 === 0 ? 4 : 3);
const adjectives = [
  "Pixel",
  "Byte",
  "Neon",
  "Paper",
  "Lunar",
  "Rusty",
  "Velvet",
  "Quiet",
  "Brave",
  "Cosmic",
  "Tiny",
  "Wild",
];
const animals = [
  "Foxes",
  "Owls",
  "Otters",
  "Moths",
  "Herons",
  "Lynxes",
  "Crows",
  "Newts",
  "Bees",
  "Wolves",
  "Hares",
  "Koi",
];
const teamsByJam = new Map<string, { ref: string; members: string[]; name: string }[]>();
let cursor = 0;
let teamNo = 0;
for (const j of jams) {
  const list: { ref: string; members: string[]; name: string }[] = [];
  const names = new Set<string>();
  for (let t = 0; t < j.teams; t++) {
    const size = sizes[teamNo]!;
    teamNo++;
    const members = pool.slice(cursor, cursor + size);
    cursor += size;
    let name = `${pick(adjectives)} ${pick(animals)}`;
    while (names.has(name))
      name = `${pick(adjectives)} ${pick(animals)} ${faker.number.int({ min: 2, max: 99 })}`;
    names.add(name);
    const ref = `team-${String(teamNo).padStart(3, "0")}`;
    list.push({ ref, members, name });
    push({
      kind: "team",
      ref,
      jam: j.ref,
      name,
      captain: members[0],
      members: members.slice(1),
      at: CREATED_AT,
    });
  }
  teamsByJam.set(j.ref, list);
}

// ---------------------------------------------------------------- timeline helpers
interface Timed {
  at: string;
  rec: Rec;
}
const later: Timed[] = [];
const memberOf = new Map<string, string>(); // participant -> team ref
for (const list of teamsByJam.values())
  for (const t of list) for (const m of t.members) memberOf.set(m, t.ref);

const tools = ["code assistant", "image model", "music model", "voice model", "upscaler"];
const submissionsByJam = new Map<
  string,
  { ref: string; team: string; ai: boolean; accepted: boolean }[]
>();
let subNo = 0;
for (const j of jams) {
  const sched = j.body.schedule as { startsAt: string; submissionDeadline: string };
  const teams = teamsByJam.get(j.ref)!.slice(0, j.submissions);
  const list: { ref: string; team: string; ai: boolean; accepted: boolean }[] = [];
  teams.forEach((t, i) => {
    subNo++;
    const ref = `sub-${String(subNo).padStart(3, "0")}`;
    const rejected = i >= j.submissions - j.rejected;
    const late = !rejected && i >= j.submissions - j.rejected - j.late;
    const ai =
      j.body.aiPolicy === "forbidden" ? rejected : faker.datatype.boolean({ probability: 0.4 });
    // on time: inside [startsAt, min(deadline, final clock)]; late: 1-29 min into the grace period
    const windowEnd = Math.min(Date.parse(sched.submissionDeadline), Date.parse(FINAL_CLOCK));
    const windowMinutes = Math.floor((windowEnd - Date.parse(sched.startsAt)) / 60_000);
    const when = late
      ? at(sched.submissionDeadline, faker.number.int({ min: 1, max: 29 }))
      : at(sched.startsAt, faker.number.int({ min: 10, max: windowMinutes - 10 }));
    const title = `${faker.word.adjective()} ${faker.word.noun()}`.replace(/^\w/, (c) =>
      c.toUpperCase(),
    );
    const body: Record<string, unknown> = {
      title: title.length >= 3 ? title : `${title} game`,
      description: faker.lorem.sentence({ min: 6, max: 14 }),
      buildUrl: `https://builds.example.test/${j.body.slug as string}/${ref}`,
      sourceUrl: `https://code.example.test/${j.body.slug as string}/${ref}`,
    };
    if (j.body.aiPolicy !== "allowed" || ai) {
      body.aiDeclaration = ai
        ? { used: true, tools: faker.helpers.arrayElements(tools, { min: 1, max: 2 }) }
        : { used: false, tools: [] };
    }
    later.push({
      at: when,
      rec: {
        kind: "submission",
        ref,
        jam: j.ref,
        team: t.ref,
        by: t.members[0],
        body,
        expect: rejected ? "rejected" : "accepted",
        ...(rejected ? { expectStatus: 422, expectCode: "ai-policy-violation" } : {}),
        late,
      },
    });
    list.push({ ref, team: t.ref, ai, accepted: !rejected });
  });
  submissionsByJam.set(j.ref, list);
}

// judging transitions: results jam judged from 03-06, judging jam from 03-13 (running jam not yet)
later.push({
  at: "2027-03-06T00:00:00Z",
  rec: { kind: "transition", jam: "jam-results", to: "judging" },
});
later.push({
  at: "2027-03-13T00:00:00Z",
  rec: { kind: "transition", jam: "jam-judging", to: "judging" },
});

// ---------------------------------------------------------------- ratings (3,000 incl. 40 self-votes)
const judgeRefs = judges.map((j) => j.ref);
const ratingWindows: Record<string, [string, number]> = {
  "jam-results": ["2027-03-06T01:00:00Z", 60 * 24 * 3], // results published at 03-10 by schedule
  "jam-judging": ["2027-03-13T01:00:00Z", 60 * 24 * 6],
};
const totalValid = 2960;
const ratedSubs = [
  ...submissionsByJam.get("jam-results")!,
  ...submissionsByJam.get("jam-judging")!,
].filter((s) => s.accepted);
const perSub = ratedSubs.map(
  (_, i) => Math.floor(totalValid / ratedSubs.length) + (i < totalValid % ratedSubs.length ? 1 : 0),
);
let ratingNo = 0;
let scoreSum = 0;
const jamOfSub = new Map<string, string>();
for (const [jam, list] of submissionsByJam) for (const s of list) jamOfSub.set(s.ref, jam);
ratedSubs.forEach((s, i) => {
  const jam = jamOfSub.get(s.ref)!;
  const [start, span] = ratingWindows[jam]!;
  const team = teamsByJam.get(jam)!.find((t) => t.ref === s.team)!;
  const candidates = shuffle([
    ...judgeRefs,
    ...participants.map((p) => p.ref).filter((p) => !team.members.includes(p)),
  ]);
  for (const rater of candidates.slice(0, perSub[i]!)) {
    ratingNo++;
    const scores: Record<string, number> = {};
    for (const c of criteria) scores[c.key] = faker.number.int({ min: 1, max: 5 });
    scoreSum += Object.values(scores).reduce((a, b) => a + b, 0);
    later.push({
      at: at(start, faker.number.int({ min: 0, max: span })),
      rec: {
        kind: "rating",
        ref: `rating-${String(ratingNo).padStart(4, "0")}`,
        submission: s.ref,
        rater,
        scores,
        expect: "accepted",
      },
    });
  }
});
// 40 self-vote attempts that must fail with 403 self-rating-forbidden
for (let k = 0; k < 40; k++) {
  const s = ratedSubs[(k * 7) % ratedSubs.length]!;
  const jam = jamOfSub.get(s.ref)!;
  const team = teamsByJam.get(jam)!.find((t) => t.ref === s.team)!;
  const [start, span] = ratingWindows[jam]!;
  ratingNo++;
  later.push({
    at: at(start, faker.number.int({ min: 0, max: span })),
    rec: {
      kind: "rating",
      ref: `rating-${String(ratingNo).padStart(4, "0")}`,
      submission: s.ref,
      rater: pick(team.members),
      scores: Object.fromEntries(criteria.map((c) => [c.key, 5])),
      expect: "rejected",
      expectStatus: 403,
      expectCode: "self-rating-forbidden",
    },
  });
}

// stable chronological order (ties keep generation order)
later.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
for (const t of later) push({ ...t.rec, at: t.at });
push({ kind: "clock", at: FINAL_CLOCK });

const accepted = later.filter((t) => t.rec.kind === "submission" && t.rec.expect === "accepted");
const expected = {
  counts: {
    users: organizers.length + judges.length + participants.length,
    jams: 3,
    teams: 120,
    members: 400,
    submissions: accepted.length,
    lateSubmissions: accepted.filter((t) => t.rec.late).length,
    aiDeclaredSubmissions: accepted.filter(
      (t) => (t.rec.body as { aiDeclaration?: { used: boolean } }).aiDeclaration?.used,
    ).length,
    ratings: totalValid,
    conflicts: 0,
  },
  checksums: {
    phases: "handmade-spring-2027:running,tiny-worlds-2027:judging,winter-echoes-2027:results",
    ratingScoreSum: String(scoreSum),
  },
};
const meta: Rec = {
  kind: "meta",
  schema: "katajam-seed.v1",
  seed: SEED,
  generator: "seed/generate.ts",
  faker: "@faker-js/faker 10.x",
  finalClock: FINAL_CLOCK,
  records: out.length + 1,
  volumes: {
    jams: 3,
    participants: 400,
    judges: 12,
    organizers: 3,
    teams: 120,
    submissions: later.filter((t) => t.rec.kind === "submission").length,
    lateSubmissions: expected.counts.lateSubmissions,
    forbiddenAiAttempts: later.filter(
      (t) => t.rec.kind === "submission" && t.rec.expect === "rejected",
    ).length,
    ratings: later.filter((t) => t.rec.kind === "rating").length,
    selfVoteAttempts: 40,
  },
  expectedFingerprint: expected,
};
const text = [meta, ...out].map((r) => JSON.stringify(r)).join("\n") + "\n";

if (process.argv.includes("--check")) {
  const committed = existsSync(SNAPSHOT)
    ? readFileSync(SNAPSHOT, "utf8").replace(/\r\n/g, "\n")
    : "";
  if (committed !== text) {
    console.error("seed snapshot differs from the generator output: run `make seed` and commit");
    process.exit(1);
  }
  console.log(`seed snapshot up to date (${out.length + 1} records)`);
} else {
  mkdirSync(dirname(SNAPSHOT), { recursive: true });
  writeFileSync(SNAPSHOT, text);
  console.log(`wrote ${SNAPSHOT} (${out.length + 1} records, ${Buffer.byteLength(text)} bytes)`);
  console.log(JSON.stringify(meta.volumes));
}
