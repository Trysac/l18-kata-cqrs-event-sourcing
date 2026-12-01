// Problem details (RFC 9457) raised by the oracle. Codes and statuses come from
// openapi/problems.yaml; a unit test keeps both in sync.
export const PROBLEM_BASE = "https://katajam.example/problems/";

export interface FieldError {
  pointer: string;
  detail: string;
}

export class Problem extends Error {
  readonly status: number;
  readonly code: string;
  readonly errors: FieldError[] | undefined;
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    code: string,
    detail: string,
    errors?: FieldError[],
    headers: Record<string, string> = {},
  ) {
    super(detail);
    this.status = status;
    this.code = code;
    this.errors = errors;
    this.headers = headers;
  }
}

const TITLES: Record<string, string> = {
  "validation-failed": "Request body or parameters are invalid",
  "invalid-cursor": "The pagination cursor is not valid",
  unauthorized: "Authentication is required",
  forbidden: "The caller may not perform this action",
  "not-team-member": "Only team members may change the submission",
  "self-rating-forbidden": "Members may not rate their own submission",
  "conflict-of-interest": "The rater declared a conflict with this submission",
  "not-found": "The resource does not exist",
  "slug-taken": "Another jam already uses this slug",
  "handle-taken": "The handle belongs to a user with another role",
  "invalid-phase-transition": "A jam can only advance to its next phase",
  "team-name-taken": "Another team in this jam uses this name",
  "already-in-team": "The participant already belongs to a team in this jam",
  "team-full": "The team reached the maximum size of the jam",
  "team-registration-closed": "Teams can change only during registration or running",
  "submissions-not-open": "Submissions open when the jam is running",
  "submission-locked": "The submission deadline and grace period are over",
  "rating-closed": "Ratings are accepted only while the jam is in judging",
  "conflict-already-declared": "This conflict of interest was already declared",
  "extension-not-allowed": "Deadlines can be extended only before submissions close",
  "unsupported-media-type": "The body must be application/json",
  "ai-declaration-required": "This jam requires an AI usage declaration",
  "ai-policy-violation": "This jam forbids the use of AI tools",
  "criteria-mismatch": "Scores must cover exactly the criteria of the jam",
  "idempotency-mismatch": "The Idempotency-Key was used with a different request",
  "reserved-criterion-key": "The criterion key ai-usage is reserved",
  "rate-limited": "Too many requests",
  internal: "Unexpected server error",
};

export const problemCodes = (): Record<string, string> => ({ ...TITLES });

export function problemBody(p: Problem, instance: string): Record<string, unknown> {
  return {
    type: PROBLEM_BASE + p.code,
    title: TITLES[p.code] ?? p.code,
    status: p.status,
    detail: p.message,
    instance,
    code: p.code,
    ...(p.errors ? { errors: p.errors } : {}),
  };
}

export const notFound = (what: string) => new Problem(404, "not-found", `${what} not found`);
export const forbidden = (detail: string) => new Problem(403, "forbidden", detail);
export const invalid = (pointer: string, detail: string) =>
  new Problem(400, "validation-failed", detail, [{ pointer, detail }]);
