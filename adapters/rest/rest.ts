// Primary adapter: REST (spec openapi/katajam.openapi.yaml) over the shared chassis. It only
// translates HTTP to use cases and DomainError codes to RFC 9457 problems; no rule lives here.
// Every response says how fresh its reads are (ADR-0012): `X-Consistency: eventual` and the
// global position the read model had reached when the response was built.
import type { Chassis, Ctx, Res } from "#shared/chassis.ts";
import { decodeCursor, encodeCursor, limitOf, Problem, statusOf } from "#shared/http.ts";
import { DomainError } from "#domain/errors.ts";
import type { ExtendBy, JudgeType, Phase, Role } from "#domain/events.ts";
import type { CreateJamInput } from "#domain/jam.ts";
import type { PutSubmissionInput } from "#domain/submission.ts";
import { ConcurrencyError } from "#eventstore/event-store.ts";
import type { UseCases, User, WebhookInput } from "#application/usecases.ts";

/** Domain errors become problems with the catalog status of their code; a lost race is a 409. */
export function toProblem(e: unknown): unknown {
  if (e instanceof ConcurrencyError) {
    return new Problem(
      statusOf("concurrent-modification"),
      "concurrent-modification",
      "another command changed the resource first; retry the request",
    );
  }
  if (!(e instanceof DomainError)) return e;
  return new Problem(
    statusOf(e.code),
    e.code,
    e.message,
    e.pointer !== undefined ? [{ pointer: e.pointer, detail: e.message }] : undefined,
  );
}

export function registerRest(c: Chassis<User>, uc: UseCases): void {
  const route = (
    method: "GET" | "POST" | "PUT" | "DELETE",
    url: string,
    opts: { schema?: string; auth?: boolean },
    handler: (ctx: Ctx<User>) => Promise<Res>,
  ) =>
    c.route(method, url, opts, async (ctx) => {
      let res: Res;
      try {
        const minPosition = ctx.query.minPosition;
        if (method === "GET" && minPosition !== undefined) await uc.awaitPosition(minPosition);
        res = await handler(ctx);
      } catch (e) {
        throw toProblem(e);
      }
      return {
        ...res,
        headers: {
          ...res.headers,
          "x-consistency": "eventual",
          "x-projection-position": String(uc.readPosition()),
        },
      };
    });
  const unit = (ctx: Ctx<User>) => (ctx.traceparent ? { traceparent: ctx.traceparent } : {});
  const me = (ctx: Ctx<User>) => ctx.user!;

  route(
    "POST",
    "/api/v1/auth/demo-token",
    { schema: "auth.schema.json#/$defs/DemoTokenRequest" },
    async (ctx) => {
      const b = ctx.body as { role: Role; handle: string; judgeType?: JudgeType };
      const user = await uc.demoUser(unit(ctx), b.role, b.handle, b.judgeType);
      return {
        status: 200,
        body: {
          accessToken: c.issuer().issue(user.id, user.role, user.handle),
          tokenType: "Bearer",
          expiresIn: 3600,
          // a demo token is only issued to an active profile (CS5)
          user: { ...user, deleted: false },
        },
      };
    },
  );

  route(
    "POST",
    "/api/v1/jams",
    { schema: "jam-requests.schema.json#/$defs/CreateJam", auth: true },
    async (ctx) => {
      const jam = await uc.createJam(unit(ctx), me(ctx), ctx.body as CreateJamInput);
      return { status: 201, body: jam, headers: { location: `/api/v1/jams/${jam.slug}` } };
    },
  );
  route("GET", "/api/v1/jams", {}, async (ctx) => {
    const page = await uc.listJams(
      unit(ctx),
      ctx.user,
      decodeCursor(ctx.query.cursor, "jams"),
      limitOf(ctx.query.limit),
    );
    return {
      status: 200,
      body: { data: page.items, nextCursor: encodeCursor(page.lastKey, "jams") },
    };
  });
  route("GET", "/api/v1/jams/:slug", {}, async (ctx) => ({
    status: 200,
    body: await uc.getJam(unit(ctx), ctx.user, ctx.params.slug!),
  }));
  route(
    "POST",
    "/api/v1/jams/:slug/phase-transitions",
    { schema: "jam-requests.schema.json#/$defs/PhaseTransition", auth: true },
    async (ctx) => ({
      status: 200,
      body: await uc.transition(
        unit(ctx),
        me(ctx),
        ctx.params.slug!,
        (ctx.body as { to: Phase }).to,
      ),
    }),
  );
  route(
    "POST",
    "/api/v1/jams/:slug/deadline-extensions",
    { schema: "jam-requests.schema.json#/$defs/DeadlineExtension", auth: true },
    async (ctx) => {
      const body = ctx.body as { extendBy: ExtendBy; reason: string };
      return {
        status: 200,
        body: await uc.extendDeadline(
          unit(ctx),
          me(ctx),
          ctx.params.slug!,
          body.extendBy,
          body.reason,
        ),
      };
    },
  );

  route(
    "POST",
    "/api/v1/jams/:slug/webhooks",
    { schema: "webhook.schema.json#/$defs/CreateWebhook", auth: true },
    async (ctx) => {
      const hook = await uc.subscribeWebhook(
        unit(ctx),
        me(ctx),
        ctx.params.slug!,
        ctx.body as WebhookInput,
      );
      return {
        status: 201,
        body: hook,
        headers: { location: `/api/v1/jams/${hook.jamSlug}/webhooks/${hook.id}` },
      };
    },
  );

  route(
    "POST",
    "/api/v1/jams/:slug/teams",
    { schema: "team.schema.json#/$defs/CreateTeam", auth: true },
    async (ctx) => {
      const team = await uc.formTeam(
        unit(ctx),
        me(ctx),
        ctx.params.slug!,
        (ctx.body as { name: string }).name,
      );
      return { status: 201, body: team, headers: { location: `/api/v1/teams/${team.id}` } };
    },
  );
  route("GET", "/api/v1/teams/:teamId", {}, async (ctx) => ({
    status: 200,
    body: await uc.getTeam(unit(ctx), ctx.params.teamId!),
  }));
  route(
    "POST",
    "/api/v1/teams/:teamId/members",
    { schema: "team.schema.json#/$defs/AddMember", auth: true },
    async (ctx) => ({
      status: 200,
      body: await uc.addMember(
        unit(ctx),
        me(ctx),
        ctx.params.teamId!,
        (ctx.body as { participantId: string }).participantId,
      ),
    }),
  );
  route("DELETE", "/api/v1/teams/:teamId/members/:participantId", { auth: true }, async (ctx) => {
    await uc.removeMember(unit(ctx), me(ctx), ctx.params.teamId!, ctx.params.participantId!);
    return { status: 204 };
  });

  route(
    "PUT",
    "/api/v1/jams/:slug/teams/:teamId/submission",
    { schema: "submission.schema.json#/$defs/PutSubmission", auth: true },
    async (ctx) => {
      const { created, submission } = await uc.putSubmission(
        unit(ctx),
        me(ctx),
        ctx.params.slug!,
        ctx.params.teamId!,
        ctx.body as PutSubmissionInput,
      );
      return created
        ? {
            status: 201,
            body: submission,
            headers: { location: `/api/v1/submissions/${submission.id}` },
          }
        : { status: 200, body: submission };
    },
  );
  route("GET", "/api/v1/submissions/:submissionId", {}, async (ctx) => ({
    status: 200,
    body: await uc.getSubmission(unit(ctx), ctx.params.submissionId!),
  }));
  route("GET", "/api/v1/jams/:slug/submissions", {}, async (ctx) => {
    const list = `submissions:${ctx.params.slug!}`;
    const page = await uc.listSubmissions(
      unit(ctx),
      ctx.params.slug!,
      decodeCursor(ctx.query.cursor, list),
      limitOf(ctx.query.limit),
    );
    return {
      status: 200,
      body: { data: page.items, nextCursor: encodeCursor(page.lastKey, list) },
    };
  });

  route("GET", "/api/v1/submissions/:submissionId/ratings/me", { auth: true }, async (ctx) => ({
    status: 200,
    body: await uc.getRating(unit(ctx), me(ctx), ctx.params.submissionId!),
  }));
  route(
    "PUT",
    "/api/v1/submissions/:submissionId/ratings/me",
    { schema: "rating.schema.json#/$defs/PutRating", auth: true },
    async (ctx) => {
      const { created, rating } = await uc.castRating(
        unit(ctx),
        me(ctx),
        ctx.params.submissionId!,
        (ctx.body as { scores: Record<string, number> }).scores,
      );
      return { status: created ? 201 : 200, body: rating };
    },
  );
  route("DELETE", "/api/v1/submissions/:submissionId/ratings/me", { auth: true }, async (ctx) => {
    await uc.withdrawRating(unit(ctx), me(ctx), ctx.params.submissionId!);
    return { status: 204 };
  });
  route(
    "POST",
    "/api/v1/conflicts",
    { schema: "rating.schema.json#/$defs/DeclareConflict", auth: true },
    async (ctx) => {
      const b = ctx.body as { submissionId: string; reason?: string };
      return {
        status: 201,
        body: await uc.declareConflict(unit(ctx), me(ctx), b.submissionId, b.reason),
      };
    },
  );

  route("GET", "/api/v1/jams/:slug/leaderboard", {}, async (ctx) => {
    const asOf = ctx.query.asOf;
    return {
      status: 200,
      body:
        asOf === undefined
          ? await uc.leaderboard(unit(ctx), ctx.params.slug!)
          : await uc.leaderboardAsOf(unit(ctx), ctx.params.slug!, asOf),
    };
  });
  // kata extensions (contract/extensions/l18-extensions.openapi.yaml)
  route("GET", "/api/v1/streams/:streamId", { auth: true }, async (ctx) => ({
    status: 200,
    body: await uc.stream(me(ctx), ctx.params.streamId!),
  }));
  route("GET", "/api/v1/projections", {}, async () => ({
    status: 200,
    body: await uc.projections(),
  }));
  route("GET", "/api/v1/participants/:participantId", {}, async (ctx) => ({
    status: 200,
    body: await uc.participant(ctx.params.participantId!),
  }));
  route("DELETE", "/api/v1/participants/:participantId", { auth: true }, async (ctx) => {
    await uc.deleteParticipant(unit(ctx), me(ctx), ctx.params.participantId!);
    return { status: 204 };
  });
}
