# SEO Fix Kit regression check

A GitHub Action that checks your preview deploy before you merge. It runs the SEO Fix Kit page check on each
path of the preview and of your live site (or a saved baseline), then fails the check if the change adds
critical problems. It posts one comment on the pull request and updates that same comment on every run.

Works with Vercel, Netlify, Cloudflare Pages and any host that posts GitHub deployment statuses, or with a
preview URL you pass in yourself. The preview must be reachable from the internet without a login.

## Setup

1. Create an API key in SEO Fix Kit under Developer API.
2. Add it to your repo as the secret `SEOFIXKIT_API_KEY` (Settings, Secrets and variables, Actions).
3. Add a workflow, for example `.github/workflows/seo-check.yml`:

```yaml
name: SEO check
on:
  deployment_status:
permissions:
  contents: read
  pull-requests: write
jobs:
  seo:
    if: github.event.deployment_status.state == 'success' && github.event.deployment.environment != 'Production'
    runs-on: ubuntu-latest
    steps:
      - uses: Nishfleet/seo-fix-kit/integrations/github-action@main
        with:
          api-key: ${{ secrets.SEOFIXKIT_API_KEY }}
          production-url: https://www.example.com
          paths: |
            /
            /pricing
```

The action runs straight from this repository's `integrations/github-action` folder, so `@main` always gets the latest build. To pin a version, replace `main` with a commit SHA from this repository.

On `pull_request` events pass the preview yourself, for example
`preview-url: https://my-app-git-${{ github.head_ref }}-my-team.vercel.app`.

## Inputs

| Input            | Default                              | What it does                                                      |
| ---------------- | ------------------------------------ | ----------------------------------------------------------------- |
| `api-key`        | required                             | Your SEO Fix Kit API key                                          |
| `preview-url`    | deployment URL                       | Preview to check                                                  |
| `production-url` |                                      | Live site to compare against                                      |
| `baseline-file`  |                                      | Saved `report-file` to compare against instead of production      |
| `paths`          | `/`                                  | Pages to check, one per line or comma separated                   |
| `max-pages`      | `5`                                  | Most pages per run, capped at 25                                  |
| `fail-on`        | `critical`                           | `critical`, `warning` or `none`                                   |
| `ignore`         | `noindex, x-robots-tag`              | Leave out problems whose title or evidence has one of these words |
| `comment`        | `true`                               | Post and update one PR comment                                    |
| `github-token`   | `github.token`                       | Token for the comment                                             |
| `api-url`        | `https://seofixkit.com`              | SEO Fix Kit address                                               |
| `report-file`    | `$RUNNER_TEMP/seofixkit-report.json` | Where this run's results are written                              |

## Outputs

`result` (`pass` or `fail`), `new-critical`, `new-warnings`, `fixed`, `comment-url`, `report-file`.

## Good to know

- Each page uses one page check on the preview and one on production. Pro and Agency keys get 60 an hour and
  500 a day. Keys with no paid plan still get pass or fail from problem counts, but not problem titles.
- Previews are usually `noindex` on purpose, so those problems are left out by default.
- Pull requests from forks get no secrets, so the check cannot run there.
- A page that is new in the change has no baseline, so all of its problems count as new.
- The comment needs `pull-requests: write`. Without it the check still runs and writes the job summary.
