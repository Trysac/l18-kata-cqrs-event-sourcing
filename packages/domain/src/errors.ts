// Domain errors carry a problem code of the spec catalog; the REST adapter maps code → status.

export class DomainError extends Error {
  readonly code: string;
  /** JSON pointer of the offending field (validation-failed only). */
  readonly pointer: string | undefined;

  constructor(code: string, detail: string, pointer?: string) {
    super(detail);
    this.name = "DomainError";
    this.code = code;
    this.pointer = pointer;
  }
}

export const rejected = (code: string, detail: string) => new DomainError(code, detail);
export const forbidden = (detail: string) => new DomainError("forbidden", detail);
export const notFound = (what: string) => new DomainError("not-found", `${what} not found`);
export const invalid = (pointer: string, detail: string) =>
  new DomainError("validation-failed", detail, pointer);
