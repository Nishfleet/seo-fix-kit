# seofixkit

SEO Fix Kit on the command line: audits, AI visibility and a CI gate, built on [`@seofixkit/sdk`](../sdk-js). Node 18+.

```sh
export SEOFIXKIT_API_KEY=sfk_...        # Alerts & API in the app
npx seofixkit audit https://example.com --fail-on critical
npx seofixkit ai-visibility example.com
npx seofixkit ai-gate --site example.com --min-named 30 --min-cited 10
npx seofixkit call getAuditIssues --audit_id <id> --json
```

| Command                 | What it does                                                                                                                                                                                                                                                                                                                                   |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audit <url>`           | Starts an audit, waits for it (`--timeout`, default 900 seconds; `--no-wait` to return at once) and lists problems by severity. Exits 1 when a problem at `--fail-on` (critical, warning or none) or worse is found. `--max-pages` caps the crawl.                                                                                             |
| `ai-visibility [site]`  | Latest AI visibility check per tracked site: named and cited rates, the move since the last check with its margin of error, and lost citations.                                                                                                                                                                                                |
| `ai-gate --site <host>` | Exits 1 when the site is named under `--min-named` percent or cited under `--min-cited` percent of answers, lost more than `--max-lost` citations beyond noise (default 0), or its named or cited rate fell by more than the margin of error (turn off with `--no-fail-on-drop`). In GitHub Actions it also writes a table to the job summary. |
| `commands`              | Lists every API operation.                                                                                                                                                                                                                                                                                                                     |
| `call <operation>`      | Calls any operation by its OpenAPI `operationId`. Parameters are `--name value`; the JSON body is `--body '<json>'` or `--body @file.json`.                                                                                                                                                                                                    |

Every command takes `--json` for machine-readable output. `--mock` (or `SEOFIXKIT_MOCK=1`) answers from built-in sample data with no key, no network and no cost, so pipelines can be wired up before a key exists. `--base-url` or `SEOFIXKIT_API_URL` points at another address.

Exit codes: 0 passed, 1 a gate failed, 2 a usage or API error.

## In CI

```yaml
- name: AI visibility gate
  run: npx seofixkit ai-gate --site example.com --min-cited 10
  env:
    SEOFIXKIT_API_KEY: ${{ secrets.SEOFIXKIT_API_KEY }}
```

The gate reads the latest weekly check, so it makes no AI engine calls and costs nothing per run. AI visibility needs the Pro or Agency Workspace plan.
