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
| Report, "Content score" panel | "Write with a live score": search term, title, Markdown or HTML draft; scores in the browser; drafts stay in localStorage per brief |
| WordPress block editor | Connector plugin 1.4.0 adds a "SEO Fix Kit content score" sidebar that rescores about a second after each edit. Each editor saves their own API key there (WordPress user meta, or `SEOFIXKIT_API_KEY` in wp-config.php); the plugin proxies to the API so the key never reaches the browser |
| Google Docs | The same Apps Script add-on as the draft check, in `integrations/google-docs`: "Score against the top results" starts a brief from the search term, and "Rescore after edits" scores the document against it (owner publishes it to the Workspace Marketplace) |
| API and MCP | `POST /v1/content-briefs`, `POST /v1/content-briefs/{id}/score`; MCP `content_brief` and `get_content_score` |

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
