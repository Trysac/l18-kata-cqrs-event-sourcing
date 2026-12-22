# PostgreSQL 17 for the compose stack (ADR-0025): the official Alpine variant, patched at build,
# without gosu (its Go runtime carried the stack's only Critical and 30 Highs). Running as the
# postgres user from the start makes gosu unnecessary: the entrypoint only uses it to drop root.
FROM postgres:17.12-alpine@sha256:84962f84a57fd2e6333de040999ad81cb6497e10bbf428579955fec06c5db325
RUN apk upgrade --no-cache && rm -f /usr/local/bin/gosu
USER postgres
# compose overrides this with its own check (E121); this one serves `docker run` and the scanner
HEALTHCHECK --interval=2s --timeout=3s --retries=30 CMD pg_isready -h 127.0.0.1 || exit 1
