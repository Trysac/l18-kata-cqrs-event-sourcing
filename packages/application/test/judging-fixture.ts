// A jam in judging with two submissions and `raters` participants who may rate them (ADR-0023 tests).
import type { EventStore } from "#eventstore/event-store.ts";
import { createUseCases, type User } from "#application/usecases.ts";
import { TestableClock } from "#shared/time.ts";

export const JAM = {
  slug: "spring-jam",
  title: "Spring Jam",
  theme: "Echoes",
  timeZone: "Europe/Madrid",
  criteria: [{ key: "fun", name: "Fun", weight: 1 }],
  schedule: {
    startsAt: "2027-03-01T10:00:00Z",
    submissionDeadline: "2027-03-03T10:00:00Z",
    judgingEndsAt: "2027-03-05T10:00:00Z",
  },
};

export async function judgingJam<S extends EventStore>(store: S, raters = 4) {
  let n = 0;
  const clock = new TestableClock("2027-02-20T09:00:00.250Z");
  const uc = createUseCases({
    store,
    clock,
    ids: { next: (prefix) => `${prefix}_${String(++n).padStart(4, "0")}` },
    secrets: { generate: () => "s".repeat(64) },
    cover: () => null,
  });
  await uc.start();
  const olga = await uc.demoUser({}, "organizer", "olga");
  await uc.createJam({}, olga, JAM);
  await uc.transition({}, olga, "spring-jam", "registration");
  clock.set(Temporal.Instant.from("2027-03-01T10:00:01Z"));
  const subs: string[] = [];
  for (const name of ["ann", "bea"]) {
    const p = await uc.demoUser({}, "participant", name);
    const team = await uc.formTeam({}, p, "spring-jam", `team-${name}`);
    const { submission } = await uc.putSubmission({}, p, "spring-jam", team.id, {
      title: `Game of ${name}`,
      buildUrl: `https://example.test/${name}/build`,
      sourceUrl: `https://example.test/${name}/source`,
      aiDeclaration: { used: false, tools: [] },
    });
    subs.push(submission.id);
  }
  clock.set(Temporal.Instant.from("2027-03-04T10:00:00Z"));
  await uc.transition({}, olga, "spring-jam", "judging");
  const voters: User[] = [];
  for (let i = 0; i < raters; i++) voters.push(await uc.demoUser({}, "participant", `r${i}`));
  return { store, clock, uc, olga, subs, voters };
}
