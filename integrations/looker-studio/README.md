# SEO Fix Kit for Looker Studio

A community connector for agency client dashboards. Data sets: Audit score history (date, site, score, critical,
warnings, notices, total issues, pages crawled, from `GET /v1/looker/audits`), Issues from the latest audit in the date
range (issue, area, severity, page, count, from `GET /v1/audits/:id/issues`), and Search Console clicks, impressions,
CTR and position by day (`POST /v1/search-console/query`), and AI visibility by check and engine (named, cited,
share of voice, positive and negative tone and the top negative topic, from `GET /v1/looker/ai-visibility`), and AI traffic by
day and engine (visits from AI assistants, AI crawler visits, AI Overview impressions or Copilot citations, and AI Overview and AI Mode clicks, from
`GET /v1/looker/ai-traffic`), and keyword rankings by day (keyword, market, location (a city or ZIP, or the whole country), device, engine,
ranking page, position, best position, ranked keywords, top 3 and top 10 counts, from `GET /v1/looker/rankings`), and Google Maps local results by check (keyword, top 3
share, average Maps rank, points checked, Google reviews, from `GET /v1/looker/local`), and review topics by check (topic, your praise
and complaint shares, the map-pack rivals' average, reviews mentioning it, from `GET /v1/looker/review-themes`), and Business Profile results by check (views, calls, website
clicks, directions, messages and bookings over the 28 days before each check, from `GET /v1/looker/business-profile`). Pick
one site or all sites, and for keyword rankings optionally one keyword group (its manual tags plus the group rules it matches). Auth: an SEO Fix Kit API key sent
as `Authorization: Bearer`. Full issue titles and Search Console need a paid plan; free keys get scores, counts and
locked issue areas.

## Share it with customers (about 15 minutes, no review needed)

You need the Google account that should own the connector. No Google Cloud billing is needed.

1. Open https://script.google.com, click **New project**, and rename it "SEO Fix Kit" (click "Untitled project").
2. Click the gear (**Project Settings**) and tick **Show "appsscript.json" manifest file in editor**.
3. Back in **Editor**, open `appsscript.json`, replace everything with this folder's `appsscript.json`, then open
   `Code.gs` and replace everything with this folder's `Code.gs`. Press Ctrl+S (Cmd+S on a Mac).
4. Click **Deploy, Test deployments**, pick **Looker Studio** if asked, and copy the **Head deployment ID**.
5. Open `https://lookerstudio.google.com/datasources/create?connectorId=` followed by that ID. Approve access, paste an
   API key from SEO Fix Kit (**Account, API**), pick a data set and click **Connect**, then **Create report**. Check the
   numbers match the app.
6. Click **Deploy, New deployment**, pick **Add-on** as the type (click the gear next to "Select type" if it isn't
   shown), write "First release" as the description, and click **Deploy**. Copy the **Deployment ID**.
7. The customer link is `https://lookerstudio.google.com/datasources/create?connectorId=` followed by that deployment
   ID. Send it to customers, or ask for it to be added to the Google Sheets and Looker Studio entry in
   `shared/integrations-catalog.js` so the integrations page links it.

## Optional: the public Looker Studio gallery (Google review)

1. In Google Cloud (https://console.cloud.google.com) create a project named "SEO Fix Kit".
2. In Apps Script **Project Settings, Google Cloud Platform (GCP) Project**, click **Change project** and paste the new
   project's number.
3. In Google Cloud open **APIs and Services, OAuth consent screen**, choose **External**, fill in the app name, support
   email, logo (`public/brand/app-icon-512.png`), and the homepage, privacy and terms links on seofixkit.com, add the
   scope `https://www.googleapis.com/auth/script.external_request`, and publish the app.
4. Submit the production deployment ID through the partner connector form linked from
   https://developers.google.com/looker-studio/connector/pscc-requirements. The manifest already carries the logo,
   support, privacy and terms links the review asks for.

## Ship a new version

Paste the new `Code.gs`, then **Deploy, Manage deployments**, edit the production deployment, pick **New version** and
click **Deploy**. The link stays the same.
