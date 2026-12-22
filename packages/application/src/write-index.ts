// Write-side index (ADR-0012): the command handlers' own fold of the log. It holds the current
// state of every stream plus the cross-stream lookups the deciders need (slug, handle, team name,
// active team, the team's submission) and the version of each stream for optimistic concurrency.
// It is never served to queries: those read the projections.
import { evolveBallot, initialBallot, type BallotState } from "#domain/ballot.ts";
import type {
  BallotEvent,
  DomainEvent,
  JamEvent,
  ParticipantEvent,
  SubmissionEvent,
  TeamEvent,
  WebhookEvent,
} from "#domain/events.ts";
import { evolveJam, type Jam } from "#domain/jam.ts";
import { evolveParticipant, type ParticipantState } from "#domain/participant.ts";
import type { JamWorld, ResultSheetState } from "#domain/results.ts";
import { evolveSubmission, type Submission } from "#domain/submission.ts";
import { evolveTeam, isMember, type Team } from "#domain/team.ts";
import type { StoredEvent } from "#eventstore/event-store.ts";

export type Participant = NonNullable<ParticipantState>;
export type Webhook = WebhookEvent["data"];

export class WriteIndex {
  position = 0;
  readonly participants = new Map<string, Participant>();
  readonly handles = new Map<string, string>(); // handle -> participantId
  readonly jams = new Map<string, Jam>(); // insertion order = creation order
  readonly slugs = new Map<string, string>(); // slug -> jamId
  readonly teams = new Map<string, Team>();
  readonly submissions = new Map<string, Submission>(); // creation order
  readonly teamSubmission = new Map<string, string>(); // teamId -> submissionId
  readonly ballots = new Map<string, BallotState>(); // `${raterId}|${submissionId}`
  /** Ballot keys per submission, first-ballot order, so a result sheet reads one submission. */
  private readonly ballotKeys = new Map<string, string[]>();
  readonly webhooks = new Map<string, Webhook>();
  readonly results = new Map<string, NonNullable<ResultSheetState>>(); // jamId -> sheet
  private readonly versions = new Map<string, number>();

  version(streamId: string): number {
    return this.versions.get(streamId) ?? 0;
  }

  apply(events: readonly StoredEvent[]): void {
    for (const s of events) {
      if (s.globalPosition <= this.position) continue;
      this.applyOne(s);
      this.versions.set(s.streamId, s.streamVersion);
      this.position = s.globalPosition;
    }
  }

  jamBySlug(slug: string): Jam | undefined {
    const id = this.slugs.get(slug);
    return id === undefined ? undefined : this.jams.get(id);
  }

  ballot(raterId: string, submissionId: string): BallotState {
    return this.ballots.get(`${raterId}|${submissionId}`) ?? initialBallot;
  }

  /** The participant's current team in a jam, if any (I3). */
  activeTeamOf(jamId: string, participantId: string): string | null {
    for (const t of this.teams.values()) {
      if (t.jamId === jamId && isMember(t, participantId)) return t.id;
    }
    return null;
  }

  teamNameTaken(jamId: string, name: string): boolean {
    const n = name.toLowerCase();
    return [...this.teams.values()].some((t) => t.jamId === jamId && t.name.toLowerCase() === n);
  }

  /** Teams the participant is or was in, oldest first. */
  teamsOfParticipant(participantId: string): Team[] {
    return [...this.teams.values()].filter((t) => t.everMembers.includes(participantId));
  }

  submissionsOf(jamId: string): Submission[] {
    return [...this.submissions.values()].filter((s) => s.jamId === jamId);
  }

  /** What a scheduled or manual transition needs from the other streams. */
  world(jam: Jam): JamWorld {
    return {
      submissions: this.submissionsOf(jam.id).map((s) => ({
        id: s.id,
        teamId: s.teamId,
        version: s.version,
        createdAt: s.createdAt,
      })),
      ratingsOf: (submissionId) =>
        (this.ballotKeys.get(submissionId) ?? []).flatMap((key) => {
          const b = this.ballots.get(key);
          return b?.rating ? [{ weight: b.rating.weight, scores: { ...b.rating.scores } }] : [];
        }),
      teamName: (teamId) => this.teams.get(teamId)?.name ?? "",
    };
  }

  private applyOne(s: StoredEvent): void {
    const e = { type: s.type, data: s.data } as DomainEvent;
    switch (e.type) {
      case "ParticipantRegistered":
      case "JudgeTypeChanged":
      case "ParticipantDeleted": {
        const id = e.data.participantId;
        const prev = this.participants.get(id) ?? null;
        const next = evolveParticipant(prev, e as ParticipantEvent);
        if (!next) return;
        if (prev && prev.handle !== next.handle) this.handles.delete(prev.handle);
        this.participants.set(id, next);
        if (!next.deleted) this.handles.set(next.handle, id);
        return;
      }
      case "JamScheduled":
      case "JamPhaseChanged":
      case "ThemeRevealed":
      case "DeadlineExtended": {
        const id = e.data.jamId;
        const next = evolveJam(this.jams.get(id) ?? null, e as JamEvent);
        if (!next) return;
        this.jams.set(id, next);
        this.slugs.set(next.slug, id);
        return;
      }
      case "TeamFormed":
      case "MemberJoined":
      case "MemberLeft": {
        const id = e.data.teamId;
        const next = evolveTeam(this.teams.get(id) ?? null, e as TeamEvent);
        if (next) this.teams.set(id, next);
        return;
      }
      case "SubmissionCreated":
      case "SubmissionRevised":
      case "SubmissionLocked": {
        const id = e.data.submissionId;
        const next = evolveSubmission(this.submissions.get(id) ?? null, e as SubmissionEvent);
        if (!next) return;
        this.submissions.set(id, next);
        this.teamSubmission.set(next.teamId, id);
        return;
      }
      case "RatingCast":
      case "RatingWithdrawn":
      case "ConflictDeclared": {
        const key = `${e.data.raterId}|${e.data.submissionId}`;
        if (!this.ballots.has(key)) {
          const keys = this.ballotKeys.get(e.data.submissionId);
          if (keys) keys.push(key);
          else this.ballotKeys.set(e.data.submissionId, [key]);
        }
        this.ballots.set(
          key,
          evolveBallot(this.ballots.get(key) ?? initialBallot, e as BallotEvent),
        );
        return;
      }
      case "ResultsPublished":
        this.results.set(e.data.jamId, {
          jamId: e.data.jamId,
          publishedAt: e.data.publishedAt,
          entries: e.data.entries,
        });
        return;
      case "WebhookRegistered":
        this.webhooks.set(e.data.webhookId, e.data);
        return;
    }
  }
}
