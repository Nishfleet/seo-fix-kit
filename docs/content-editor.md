# Live content editor

Write or paste a page and watch its content score change as you type, against
the pages that rank for your search term. It is the same score as the one-shot
"Score my page" check (`shared/content-score.js`), split in two:

- `buildContentBenchmark` reads the competing pages once and keeps what they
  share: terms used by at least half of them with typical counts, their
  sections, schema types, typical length, questions and images. The benchmark
  is plain JSON.
- `scoreAgainstBenchmark` scores any page or draft against it. It needs no
  network, so the report's editor runs it in the browser on every keystroke
  and the sidebars call it after edits for free.

`buildContentScore` is the two composed; a property test checks the split
scores every page exactly like the one-shot score after a JSON round trip.

## Where it runs

| Surface | How |
| --- | --- |
| Report, "Content score" panel | "Write with a live score": search term, title, Markdown or HTML draft; scores in the browser; drafts save to the account (see "Your briefs") with localStorage as an offline cache |
| WordPress block editor | Connector plugin 1.4.0 adds a "SEO Fix Kit content score" sidebar that rescores about a second after each edit. Each editor saves their own API key there (WordPress user meta, or `SEOFIXKIT_API_KEY` in wp-config.php); the plugin proxies to the API so the key never reaches the browser Plugin 1.11.0 lists the site's saved briefs (`GET /v1/content-briefs?site=`); picking one shows the owner's notes, word target and added sections and scores against that brief, remembered per post. |
| Google Docs | The same Apps Script add-on as the draft check, in `integrations/google-docs`: "Score against the top results" starts a brief from the search term, and "Rescore after edits" scores the document against it (owner publishes it to the Workspace Marketplace) "Use a saved brief" takes a brief ID (owner, with an API key) or a writer link (no key needed: it reads `GET /api/brief-shares/<token>`, scores with `POST /api/brief-shares/<token>/score`, and an edit link saves the draft back as Markdown). The brief is remembered per document. |
| API and MCP | `GET`/`POST /v1/content-briefs`, `GET /v1/content-briefs/{id}` (with `draft`, `status`, `score`), `POST /v1/content-briefs/{id}/score`, `POST /v1/content-briefs/{id}/draft` (save a draft and/or `status`; `keep_previous`, or `restore_at` to bring a version back), `GET /v1/content-briefs/{id}/drafts`; MCP `content_brief` (`save_draft`, `status`), `get_content_score`, `get_brief_draft` and `restore_brief_draft` |

## Your briefs, drafts and share links

The editor lists the site's briefs ("Your briefs") with search term, status
(planned, writing, done), the saved draft's score and when it last changed
(`worker/lib/content-briefs.js`, routes in `worker/routes/content-briefs.js`).

- **List:** the owner's R2 index (`content-briefs/<owner hash>/index.json`, newest
  100), filtered to the report's site: `GET /api/reports/:id/content-briefs`.
- **Plan a brief:** search-opportunity rows (CTR leaks, striking distance, breakouts,
  long questions, comparisons, unanswered questions), keyword research and keyword gap
  rows, and topic clusters have a "Plan a brief" button
  (`POST /api/reports/:id/content-briefs`). It costs nothing: the brief is listed as
  planned and reads the top pages only when it's opened. Its id is the one the brief
  gets from Google's top results, so the planned entry becomes the real brief; opened
  with pasted URLs instead, the planned entry is replaced.
- **Drafts:** saved about 1.5 seconds after typing stops to
  `content-briefs/<owner hash>/<id>.draft.json` (`PUT .../content-briefs/:briefId/draft`),
  scored on the server for the list. Opening a brief on any device loads the newer of
  the server draft and that browser's copy. The first text moves a planned brief to
  writing.
- **Conflicts and history:** the editor and writer page send `baseUpdatedAt` (the
  draft's `updatedAt` when they last read or saved it). If the stored draft changed
  since, nothing is saved: the answer is 409 with the stored draft, and the page offers
  "Use their version", "Keep mine" or "Copy mine". `POST /v1/content-briefs/{id}/draft`
  takes the same check as `base_updated_at`. The Docs add-on sends the `updatedAt` it
  saw when the writer link was opened (or it last saved), so a web change since then
  stops its save with a message; clients that send none (WordPress) still overwrite.
  Before any overwrite the old draft is kept as `<id>.draft.<ms>.json`, listed in
  `<id>.history.json` (last 20): always when a different writer or client saves (the
  Docs add-on is tagged `docs`; API saves are tagged `mcp`, the `client` field, the
  `X-Seofixkit-Client` header or the User-Agent's first word), when the save cuts 30% or
  more of a draft of 20+ words (at most once per 2 minutes per writer), or when it's a
  "Keep mine" or restore, or when the save sends `keep_previous: true` (`keepPrevious` in
  MCP); otherwise at most once per 10 minutes. When the 20 slots are
  full the oldest go first, but the newest version from each writer or client stays
  (unless more than 20 writers saved, when the oldest still go). "Earlier versions" lists them (`GET .../drafts`, `?at=<ms>` for
  one; `GET /v1/content-briefs/{id}/drafts` with an API key) and Restore saves that text
  back. Replacing a brief carries its history to the new one; removing a brief removes
  it.
- **Share links:** "Share to write" or "Share to view" makes a no-login link,
  `/beta/brief/<token>` (40 hex characters). Writers get the brief's plan, the live score
  and an editable draft that saves back to the owner (`PUT /api/brief-shares/:token/draft`);
  view links are read-only. R2 keeps only `content-briefs/shares/<sha256 of token>.json`,
  and a link works only while the owner's list entry still holds that token, so a new
  link replaces the old one, "Turn off" or removing the brief kills it, and if the
  owner's plan lapses (teaser reports on) the page says to ask the sender. The page is
  served `noindex` with the app shell. Sharing and turning a link off go in the
  workspace activity log.
- **Account deletion** removes the owner's briefs, drafts, index and share records.

## Cost and caps

A brief takes Google's top results for the term (one paid results call from
the plan's monthly data allowance, cached 6 days per market like rank checks)
or up to 5 pasted URLs (no data cost). Briefs are stored per owner in R2
(`content-briefs/<owner hash>/`) and reused for 7 days for the same term,
market and URLs, so reopening a brief or scoring drafts never spends again.
Unpaid accounts can paste URLs but get no Google results calls.

## Fact coverage

Alongside the score, the editor shows how many of the topic's key facts the
draft covers and lists the missing ones (`shared/fact-coverage.js`).

- A key fact is a sentence that the AI Overview states, or that at least two
  competing pages state. Sentences match when at least 60% of their content
  words and numbers overlap, so rewording still counts. A sentence that only
  one page has is never a key fact.
- The AI Overview text comes from the brief's own Google results call, or else
  from the saved results for that term in a rank check (no extra call). With
  neither, facts come from the competing pages alone.
- A fact counts as covered when one sentence of the draft holds at least 60%
  of its words. The brief keeps at most 25 facts, and coverage is scored in
  the browser, the WordPress sidebar and the Docs sidebar with no data calls.
- Fact coverage is reported next to the content score (`factCoverage` in the
  score API) and doesn't change the score itself. When it is under 60%, the
  next actions list starts with the first missing fact.

## Inclusive language

The editor, both sidebars, the score API (`inclusiveLanguage`) and the
one-shot score also list wording to review (`shared/inclusive-language.js`):
about 40 phrases across age, disability, gender, sexual orientation, origin,
income and tech terms such as "whitelist". Each comes with a suggestion and a
level: "avoid" for terms widely seen as offensive, "consider" for ones that
depend on context. Phrases only match as whole words. The check runs on the
draft text alone and never changes the content score.
## The brief's plan

Each brief also has `plan`, a one-shot brief a writer can start from
(`shared/content-brief.js`):

- the target keyword and up to 8 secondary keywords, with volume, CPC and
  difficulty. Candidates are the ranking pages' shared two-word terms, checked with one
  keyword-volume call (about $0.011, cached 30 days). Without the data provider,
  the candidates come back without volumes.
- `targetWords`: the median length of the ranking pages.
- `outline`: H2s that at least 2 ranking pages share, in the order they usually
  appear, with the H3s under them. A last "Questions people ask" section holds
  Google's People also ask questions.
- `title` and `metaDescription`, trimmed to fit Google's width, plus the
  ranking pages' own titles for comparison.
- `internalLinks`: up to 5 of the site's own indexable pages (from its latest
  audit) whose title or URL shares the keyword's words, so they can link to the new
  page.

## Monthly content inventory

Each site linked to a Search Console property gets its busiest pages graded once a month
(`worker/lib/content-inventory.js`, run from the `data` cron lane): 25 pages on Pro and
100 on Agency Workspace (`INVENTORY_PAGES`). One-time Fix Packs are not included.

- **Seed:** on the first tick of a month, the job reads 28 days of `page` × `query` rows
  (ending 3 days ago). It keeps the site's own pages and picks each page's
  biggest-click search (`inventoryPages`). Rows go into `content_inventory_pages` as
  `pending`, and `content_inventory_sites` records the month (migration 0202).
- **Grade:** each tick grades 6 pending pages the same way as the editor. It takes the
  top results for the page's search (`competitorsFromSerp`, 7-day SERP cache, plan
  allowance), reads them, and runs `buildContentScore`. Pages that can't be graded are
  kept as `failed` with a note.
- **Alert:** once no page of the site's month is pending, grades are compared with the
  month before (`gradeDrops`). A page down 10 or more points sends the
  "fell behind its top results" email and the `content.grade_dropped` webhook
  (also shown in chat apps and push).
- **Read it:** `GET /api/reports/:id/content-inventory?month=YYYY-MM`,
  `GET /v1/audits/:id/content-inventory`, or MCP `get_content_inventory`. The report shows
  the "Content inventory" panel with month buttons, grades, last month's grade and a
  CSV export.
- Set `CONTENT_INVENTORY=false` to stop the job. Account deletion clears both tables.
