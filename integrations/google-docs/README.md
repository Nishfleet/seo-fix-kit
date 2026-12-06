# SEO Fix Kit for Google Docs

An editor add-on that checks a draft before it is published: word count, section headings, title width in pixels, and
where the search term appears. With up to 5 competing URLs it also scores the draft against them and lists the missing
terms and sections. It calls `POST /v1/draft-check` with the user's own SEO Fix Kit API key (paid plans).

"Score against the top results" needs only the search term: it calls `POST /v1/content-briefs`, which finds the pages that rank, and then "Rescore after edits" calls `POST /v1/content-briefs/{id}/score` against that saved brief, with no new search.

Files: `appsscript.json` (scopes: current document only, sidebar, outbound calls to seofixkit.com), `Code.gs`,
`Sidebar.html`.

## Publishing (needs a Google account and a Google Cloud project)

1. Create a standalone Apps Script project at script.google.com and copy the three files in (or `npx @google/clasp push`).
2. In Project settings, switch to a standard Google Cloud project you own.
3. In that Cloud project, configure the OAuth consent screen (external, the three scopes above) and enable the
   Google Workspace Marketplace SDK. Fill in the app listing (name, icons, support and privacy URLs on seofixkit.com).
4. Deploy, New deployment, Add-on, and paste the deployment id into the Marketplace SDK App Configuration
   (Docs add-on, editor add-on).
5. Submit for OAuth verification and Marketplace review. Review usually takes a few weeks.

To try it before review: Deploy, Test deployments, Install, then open any Doc and use Extensions, SEO Fix Kit.
