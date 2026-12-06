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
