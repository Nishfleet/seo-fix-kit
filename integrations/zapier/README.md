# SEO Fix Kit for Zapier

Triggers: one for every webhook event in `shared/webhook-events.js` (27 today, from Audit Finished to Portal Comment)
as REST hooks on `POST/DELETE /v1/webhooks`. Actions: Start Audit, Check a Page, Add a Site, Check Prospect Sites,
Send Review Requests, Create Client Report Link, Email Report to Client, Record Outreach, Add a Chart Note, Submit URLs
to Bing, Ask About an Audit, Track AI Questions and Run AI Visibility Check. Searches: Find Latest Audit, Get Audit
Issues and Get AI Visibility. Each calls the documented `/v1`
endpoint. Auth: an SEO Fix Kit API key sent as `Authorization: Bearer`.

Each trigger flattens its event's `data` into Zap fields: nested keys are joined with `_`; a list keeps its items as line items, plus `_count`, a `_text` field with one line per item, and `_first_` fields for the first item. Every trigger has an optional **Only for site** field that limits the webhook to one site, and its sample comes from `WEBHOOK_EVENT_SAMPLES`. The trigger list lives in `events.js`, generated from `shared/webhook-events.js`. After adding an event there, run
`npm run integration-events` from the repository root; a test fails until you do.

## Publish it (about 20 minutes, then Zapier's review)

You need Node 22 or later and a free Zapier account.

1. Sign in at https://developer.zapier.com with the Zapier account that should own the listing. Accept the developer
   terms if it asks.
2. In a terminal, from the repository root:

   ```sh
   cd integrations/zapier
   npm install
   npx zapier-platform-cli login
   ```

   Enter your Zapier email and password (or the deploy key from developer.zapier.com, Settings, Deploy Keys).

3. Register the integration once:

   ```sh
   npx zapier-platform-cli register "SEO Fix Kit"
   ```

   Pick **Marketing** or **Developer Tools** as the category, and **Public** as the audience. This writes a `.zapierapprc`
   file. Keep it out of git; it only holds the integration's id.

4. Check and upload:

   ```sh
   npx zapier-platform-cli validate --fail-for-publishing
   npx zapier-platform-cli push
   ```

   Fix anything `validate` lists before pushing.

5. At https://developer.zapier.com open **SEO Fix Kit**, then **Integration Home**, and fill in:
   - Logo: `public/brand/app-icon-512.png` from this repository.
   - Description: "Start SEO audits and get alerts when audits finish, pages break or search clicks drop."
   - Homepage: https://seofixkit.com, support: https://seofixkit.com/support, privacy: https://seofixkit.com/privacy.
6. In the Zapier editor (https://zapier.com/app/editor) build a test Zap for the main triggers (Audit Finished, Page Broke, Search Clicks Dropped) and the action, using an API
   key from SEO Fix Kit (Account, API). Turn each Zap on once so Zapier records a successful run.
7. Back in the developer dashboard open **Publishing**, answer the checklist and click **Submit for review**. Zapier
   usually replies within a few weeks. Once it's public, change the Zapier entry in `shared/integrations-catalog.js`
   to link the public Zapier page.

## Ship a new version

Raise `version` in `package.json`, run `validate` and `push`, then promote the version from the dashboard
(**Manage, Versions, Promote**). Removing a trigger or action is a breaking change that needs a new major version.
