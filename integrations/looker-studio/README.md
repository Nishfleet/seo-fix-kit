# SEO Fix Kit for Looker Studio

A community connector for agency client dashboards. Data sets: Audit score history (date, site, score, critical,
warnings, notices, total issues, pages crawled, from `GET /v1/looker/audits`), Issues from the latest audit in the date
range (issue, area, severity, page, count, from `GET /v1/audits/:id/issues`), and Search Console clicks, impressions,
CTR and position by day (`POST /v1/search-console/query`). Pick one site or all sites. Auth: an SEO Fix Kit API key sent
as `Authorization: Bearer`. Full issue titles and Search Console need a paid plan; free keys get scores, counts and
locked issue areas.

Publish (needs a Google account; no Google Cloud billing):

1. Go to https://script.google.com and create a new project named "SEO Fix Kit".
2. Project Settings: tick "Show appsscript.json manifest file in editor".
3. Replace `appsscript.json` with this folder's `appsscript.json`, and replace `Code.gs` with this folder's `Code.gs`.
   Save.
4. Deploy > Test deployments > Looker Studio > copy the Head deployment ID, then open
   `https://lookerstudio.google.com/datasources/create?connectorId=HEAD_DEPLOYMENT_ID`, paste an API key from the API
   keys section of the SEO Fix Kit dashboard, and build a test report.
5. Deploy > New deployment > type "Add-on", describe it, and Deploy. The deployment ID lives only in Apps Script and
   the Looker Studio link you share, never in this repo. Share
   `https://lookerstudio.google.com/datasources/create?connectorId=DEPLOYMENT_ID` with customers.
6. Optional, for the public gallery: link the script to a standard Google Cloud project (Project Settings > Google
   Cloud Platform project), set up its OAuth consent screen, then submit the production deployment through the Looker
   Studio partner connector form at https://developers.google.com/looker-studio/connector/pscc-requirements. The
   manifest already carries the logo, support, privacy and terms links the review asks for.
