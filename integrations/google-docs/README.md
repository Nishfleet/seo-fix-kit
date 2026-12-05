# SEO Fix Kit content score for Google Docs

A Google Docs add-on that scores the open document against the pages ranking
for a search term, using the same score as the live editor in the report
(`shared/content-score.js`). It calls `POST /v1/content-briefs` once per search
term and `POST /v1/content-briefs/:id/score` each time the writer presses
Rescore. It reads headings, paragraphs and list items. Scoring a draft makes no paid data calls.

Files: `appsscript.json` (manifest, minimal scopes: the current document, the
sidebar and requests to seofixkit.com only), `Code.gs`, `Sidebar.html`.

## Publish (owner step)

1. Create an Apps Script project (script.google.com), paste the three files,
   and link it to a Google Cloud project with an OAuth consent screen.
2. Test it with Deploy > Test deployments > Google Docs.
3. Publish on the Google Workspace Marketplace (Marketplace SDK in the Cloud
   project). Until then, anyone can use it by copying the script into
   Extensions > Apps Script inside their own document.

Users paste an API key from Developers in their SEO Fix Kit account. The key is
kept in their Apps Script user properties.
