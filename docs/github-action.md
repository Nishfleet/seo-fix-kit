# GitHub Action: SEO check on every pull request

The action in `integrations/github-action/` checks a customer's preview deploy before they merge. It calls
`POST /v1/page-check` with their API key for each path on the preview and on production (or a saved baseline),
fails the check when the change adds problems at the `fail-on` level, and keeps one pull request comment up to
date with new and fixed problems and a link to the full check for each page.

Customers use it straight from this repository: `uses: Nishfleet/seo-fix-kit/integrations/github-action@main`
(or a commit SHA in place of `main`). Setup, inputs and outputs are in
[the action README](../integrations/github-action/README.md).

## Why page checks, not audits

Preview hosts such as `*.vercel.app`, `*.netlify.app` and `*.pages.dev` cannot be verified, and `POST /v1/audits`
needs a verified site. `POST /v1/page-check` accepts any public URL with a key, with the same private address
guard and the per-key limits (60 an hour, 500 a day, 20 an hour per site). So the action needs no server change.
`max-pages` is capped at 25.

## Publishing to the GitHub Marketplace (owner)

The Marketplace only lists actions from a public repo with `action.yml` at its root, and the repo cannot hold
workflow files.

1. Create a public repo, for example `Nishfleet/seofixkit-action`.
2. Copy `action.yml`, `package.json`, `README.md`, `dist/` and `examples/` from `integrations/github-action/`
   to its root.
3. Commit, then tag: `git tag -a v1.0.0 -m v1.0.0 && git tag -f v1 && git push origin v1.0.0 v1 --force`.
4. On GitHub, draft a release from `v1.0.0`, tick "Publish this Action to the GitHub Marketplace", accept the
   agreement (needs 2FA), pick the Continuous integration category, and publish.
5. For later changes, copy the folder again, tag `v1.x.y`, and move `v1` to it.

Once it is listed, switch `uses:` in the README and `examples/seo-check.yml` to the new repo (for example
`Nishfleet/seofixkit-action@v1`). Until then, keep the in-repo path, which works today.
