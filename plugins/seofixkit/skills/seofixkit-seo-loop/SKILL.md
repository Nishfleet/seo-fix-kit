---
name: seofixkit-seo-loop
description: >-
  Run SEO on a schedule through SEO Fix Kit's hosted MCP
  (https://seofixkit.com/mcp): find pages close to page one, draft the safe
  fixes as one rolling pull request or CMS preview, let a person publish once,
  then watch each change for 14 days and flag a rollback if traffic falls.
  Ships cron and GitHub Action templates. Use for "run my SEO every day",
  scheduled agents or self-driving SEO.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Scheduled SEO loop: Find, Draft, Publish, Watch

A daily run finds what to fix and drafts it. A person publishes once. The next runs watch what shipped.

## Setup (about 5 minutes)

1. Create a **read-only** key (Alerts & API, then "Read only" next to Create API key) and keep it as a secret named `SEOFIXKIT_API_KEY`. Scheduled runs can't sign in through a browser, so they send `Authorization: Bearer <key>`. A read-only key can read, preview and check, but every write (fixes, rollbacks, audits, notes, posts, settings) answers 403 `READ_ONLY_KEY`, so even a fooled agent can't publish.
2. Pick a runner and copy its template from `templates/`:
   - GitHub Actions, site in a repo: `daily-loop.yml` (daily draft pull request) and `weekly-scoreboard.yml` (read-only Monday report) go in `.github/workflows/`. Add `ANTHROPIC_API_KEY` and `SEOFIXKIT_API_KEY` as repository secrets, and set `SITE` in the file. Install the Claude GitHub App on the repo (https://github.com/apps/claude): the daily job pushes and opens its pull request as that app, so your CI and preview deploys run on it. Don't pass `github_token: ${{ github.token }}` instead: GitHub runs no workflows on pushes made with that token, and repos with "Allow GitHub Actions to create and approve pull requests" turned off (Settings, Actions, General) refuse the pull request. To use your own GitHub App, pass its token from `actions/create-github-app-token@v3` as `github_token`.
   - Any server with cron: `crontab.txt` has the daily and weekly lines for Claude Code (`claude -p`) and Codex (`codex exec`), plus the MCP config each needs.
3. Run the daily job once by hand (Run workflow, or the cron line in a shell) and read its summary before you leave it on.

## Tools

| Tool | Use |
| --- | --- |
| `list_sites` | The verified site the key can reach |
| `gsc_opportunities` | Striking-distance pages (positions 5-20), CTR leaks, breakout queries, pages that lost all impressions, unindexed pages |
| `gsc_query` | Non-brand clicks and impressions for a page or query over exact dates, for the baseline and the watch |
| `list_audits`, `get_audit`, `get_audit_issues` | Open problems from the latest audit (your scheduled audits keep it fresh), with evidence and the fix |
| `get_cms_fixes`, `get_cms_fix_preview` | For CMS sites: the fixes ready to write and their before and after, nothing written |
| `serp_results` | Google's top 10 for the page's main query, for a copy fix on a striking-distance page (one paid results call, cached 6 days) |
| `compare_reports` | New and fixed problems since the last audit, for the weekly scoreboard |
| `list_site_notes` | Google updates, deploys and fixes applied, to explain a change in the watch |

## Daily run

1. **Check yesterday.** In a repo, look for the open pull request on the branch `seofixkit/rolling-fixes`. If it is still open, add to it; never open a second one. If it merged since the last run, read a 7-day baseline of non-brand clicks and impressions for each page with `gsc_query` (end the window 3 days ago, since Search Console lags) and post it with `gh pr comment` on the merged pull request. Merged pull requests from that branch, with their merge dates and baseline comments, are the record of what shipped.
2. **Find.** Call `gsc_opportunities` and keep non-brand queries only (the brand list is in the prompt; include misspellings and product names). Pick at most 5 pages: striking-distance pages with the most impressions first, then CTR leaks. Add open high-severity items from `get_audit_issues` on the same pages. If the latest audit is older than 7 days, say so in the summary; a read-only key can't start one.
3. **Draft.** Make only safe, mechanical changes: title and meta description aligned with the main query, canonical tags, FAQ or Breadcrumb JSON-LD that matches visible text, and internal links from related pages. Use `serp_results` for the title and opening of a striking-distance page. Commit to `seofixkit/rolling-fixes` and keep one pull request whose body lists each page, the query, its position and impressions, and what changed. For a CMS site, call `get_cms_fix_preview` and put its rows in the run summary instead.
4. **Publish (a person).** Merging the pull request, or applying the preview in the report or with `apply_cms_fixes` in an attended session, is the only publish step. A scheduled run never calls `apply_cms_fixes` or `rollback_cms_fix`.
5. **Watch.** For each page shipped in the last 14 days, fetch it and check status 200, title, meta description, canonical and that JSON-LD parses. After 7 complete days, compare non-brand clicks and impressions with the baseline. Flag a rollback when clicks fall 25% or more on a baseline of 10 or more clicks, or impressions fall 25% or more on a baseline of 100 or more. Below those baselines, say "too little data", not "stable".

## Weekly scoreboard (read-only)

Monday, last 7 complete days (ending 3 days ago) against the 7 before: non-brand clicks and impressions, pages shipped and their watch state (in a repo, `gh pr list --head seofixkit/rolling-fixes --state merged` gives what shipped and when, and `gh pr view <number> --comments` its baseline), new and fixed problems from `compare_reports`, and the 3 next pages to work on. Write nothing.

## Rules

- Never edit `robots.txt`, delete or redirect live URLs, change hreflang or another language's copy, or move analytics and ad tags. Put those in the summary for a person.
- Use a read-only key. The templates also allow only the tools in the table above, by name, and still deny `apply_cms_fixes` and `rollback_cms_fix`. The agent never sees the API key: it sits only in the MCP config file, which the templates deny reading, and the shell is limited to named `git` and `gh pr` commands (list, view, create, edit, comment; never `gh pr merge`) with no `curl`. Keep it that way: the run reads outside pages and search queries, so any other write tool (review replies, ads changes, Business Profile edits, settings) must stay out of reach.
- One rolling pull request per site. Keep it under 20 files; leave the rest for the next run.
- A source that fails shows as `failed: <reason>` in the summary, never as 0. Missing or incomplete Search Console days are "waiting for data".
- If a tool returns `connect_url` or `upgrade_url`, put it in the summary and stop.
- Search Console needs a Fix Pack, Pro or Agency Workspace. Pro and Agency accounts with a connected CMS can also turn on Autopilot in the report, which applies audit fixes after each scheduled audit with no runner to host.
