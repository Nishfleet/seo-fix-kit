# SEO Fix Kit for Google Docs

An editor add-on that checks a draft before it is published: word count, section headings, title width in pixels, and
where the search term appears. With up to 5 competing URLs it also scores the draft against them and lists the missing
terms and sections. It calls `POST /v1/draft-check` with the user's own SEO Fix Kit API key (paid plans).

"Score against the top results" needs only the search term: it calls `POST /v1/content-briefs`, which finds the pages
that rank, and then "Rescore after edits" calls `POST /v1/content-briefs/{id}/score` against that saved brief, with no
new search.

Files: `appsscript.json` (scopes: current document only, sidebar, outbound calls to seofixkit.com), `Code.gs`,
`Sidebar.html`.

## Try it yourself first (5 minutes)

1. Open https://script.google.com, click **New project**, and rename it "SEO Fix Kit".
2. Click the gear (**Project Settings**) and tick **Show "appsscript.json" manifest file in editor**.
3. In **Editor**, replace `appsscript.json` and `Code.gs` with this folder's files. Click **+**, **HTML**, name it
   `Sidebar`, and paste this folder's `Sidebar.html`. Save.
4. Click **Deploy, Test deployments, Install**. Pick **Google Docs** as the test document type if asked.
5. Open any Google Doc, then **Extensions, SEO Fix Kit, Open**, paste an API key from SEO Fix Kit (**Account, API**) and
   check a draft.

## Publish it to everyone (Google review, usually a few weeks)

1. In Google Cloud (https://console.cloud.google.com) create a project named "SEO Fix Kit Docs".
2. In Apps Script **Project Settings, Google Cloud Platform (GCP) Project**, click **Change project** and paste that
   project's number.
3. In Google Cloud open **APIs and Services, OAuth consent screen**: choose **External**, fill in the app name, support
   email, logo (`public/brand/app-icon-512.png`) and the homepage, privacy and terms links on seofixkit.com, add the three
   scopes from `appsscript.json`, and save.
4. In Google Cloud open **APIs and Services, Library**, search for **Google Workspace Marketplace SDK** and click
   **Enable**.
5. In Apps Script click **Deploy, New deployment**, pick **Add-on**, describe it, click **Deploy**, and copy the
   **Deployment ID**.
6. In the Marketplace SDK open **App Configuration**: tick **Docs add-on**, choose **Editor add-on**, paste the deployment
   ID, set visibility to **Public**, and save.
7. Open **Store Listing**: add the short and long description, the 128 px and 32 px icons, at least one 1280 by 800
   screenshot of the sidebar, and the support, privacy and terms links. Click **Publish**.
8. Back on the OAuth consent screen click **Prepare for verification** and submit. Google checks the scopes, then the
   Marketplace team reviews the listing.
