# Deploy

Only the **static site** is deployed. The reference oracle is a test fixture and is never
published as a service.

| Target | Where | How |
|---|---|---|
| Spec site and panel | Cloudflare Pages project `katajam-spec`, custom domain `katajam-spec.<PORTFOLIO_DOMAIN>` | `make site && make deploy` (Wrangler pinned to 4.158.0, `wrangler.toml`; scope the token to Pages Edit on this project only) |
| Release tarball for katas | GitHub release `spec-vX.Y.Z` of this repository | `git tag` + `gh release create` (see `CHANGELOG.md`) |
| Conformance image | `ghcr.io/trysac/katajam-conformance:1` | `docker build -f conformance/Dockerfile .` — Docker phase, not yet authorized |

`make deploy` stops with a clear message when `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` or
`PORTFOLIO_DOMAIN` is missing. Security headers (CSP, `nosniff`, referrer and permissions
policies) are served from `site/assets/_headers`; the pages also carry a CSP meta tag.

Wave-2 rule 4: the family sheet's "GitHub Pages" is read as Cloudflare Pages on the project
subdomain (protocol §7). One portfolio domain, managed in Cloudflare, bought by Miguel.

The steps that only Miguel can do are in [`handoff/miguel-checklist.md`](handoff/miguel-checklist.md).
