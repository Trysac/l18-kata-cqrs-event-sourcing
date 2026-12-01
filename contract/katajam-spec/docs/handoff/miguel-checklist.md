# Miguel checklist — r2-katajam-spec

Everything that does not depend on you is done and verified with `make ci`. These are the only
open items, in the order that unblocks the most.

## Before making the repository public

0. **Author e-mail in the git history** (security review M1). Every commit carries the git identity
   configured on this PC, which is a personal university address. The wave-2 rule says the repo
   goes public at closure; I left it **private** because publishing that address is your call.
   - Option A (recommended): rewrite authorship to your GitHub noreply address, then publish.
     ```bash
     git -C r2-katajam-spec filter-repo --mailmap <mailmap-file>   # maps the address to ID+user@users.noreply.github.com
     git -C r2-katajam-spec push --force --tags origin main
     gh repo edit Trysac/r2-katajam-spec --visibility public --accept-visibility-change-consequences
     ```
   - Option B: accept the address as is and only run the last command.
   - Verify: `git log --format='%ae' | sort -u` shows only the address you chose.

## Keys and accounts

1. **Portfolio domain in Cloudflare** (shared by every project; buy it once).
   - Where: Cloudflare dashboard → Domain registration.
   - Why: the site lives at `katajam-spec.<PORTFOLIO_DOMAIN>` (protocol §7).
   - Verify: `PORTFOLIO_DOMAIN=<domain> make doctor` shows `ok PORTFOLIO_DOMAIN`.
2. **Cloudflare API token and account id for Pages** (scope: *Cloudflare Pages — Edit* on the
   account).
   - Where: Cloudflare dashboard → My Profile → API Tokens → Create token.
   - Why: `make deploy` publishes `site/dist` with Wrangler.
   - Verify: set `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the shell (never in a
     file in the repo), then `make doctor` shows both `ok`.

## Deploy

3. **First deploy of the site** (after 1 and 2).
   ```bash
   make site && make deploy
   ```
   Then, in the Pages project `katajam-spec`, add the custom domain
   `katajam-spec.<PORTFOLIO_DOMAIN>` (DNS proxied through Cloudflare).
   - Verify: `curl -sI https://katajam-spec.<PORTFOLIO_DOMAIN>/ | grep -i content-security-policy`.
4. **Set the repository Website field** once the site is live.
   ```bash
   gh repo edit Trysac/r2-katajam-spec --homepage https://katajam-spec.<PORTFOLIO_DOMAIN>
   ```
5. **Authorize Docker for this project** (RAM estimate 1 GB) to run
   [`odd/tasks/docker-phase.md`](../../odd/tasks/docker-phase.md): build the conformance image,
   run it against the oracle, publish it to GHCR, ZAP baseline.
   - Verify: `make docker-phase` (to be enabled in that phase) and the evidence folder of that day.

## Reviews

6. **Revisable decisions** — read and confirm or overrule (each ADR says what changes if you
   overrule it):
   - [ADR-0002](../adr/0002-reference-oracle.md) reference oracle in the spec repo;
   - [ADR-0003](../adr/0003-contract-tooling.md) standard validators instead of factory utilities;
   - [ADR-0004](../adr/0004-problem-type-uris.md) problem URIs on `katajam.example`;
   - [ADR-0006](../adr/0006-toolchain-versions.md) versions (TypeScript 7, k6 2.3, faker 10);
   - [ADR-0007](../adr/0007-domain-ambiguities.md) how the sheet's one-line rules were made exact.
7. **`portfolio.yaml` `draft: true`** — set to `false` after you review the commercial texts.
