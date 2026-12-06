# HighLevel (GoHighLevel / LeadConnector) app

Code: `shared/gohighlevel.js`, `worker/lib/gohighlevel.js`, `worker/routes/gohighlevel.js`,
`src/pages/beta/HighLevelCard.jsx`, migration `0145_gohighlevel.sql`. Tests: `test/gohighlevel.test.mjs`.

## What it does

- OAuth 2.0 install from the HighLevel Marketplace, for a sub-account (Location) or an agency (Company). An agency
  install mints a Location token for every sub-account that has the app (`/oauth/installedLocations`,
  `/oauth/locationToken`). Tokens are sealed with `FIX_APPLY_ENCRYPTION_KEY` in `ghl_connections`, one row per owner
  and location, and refreshed 5 minutes before expiry (refresh tokens rotate on use).
- Each sub-account can be linked to one of the owner's sites and a pipeline (and stage).
- Audit widget leads go to the sub-account marked "Send audit widget leads here": contact upsert (tag `seo-audit`),
  opportunity upsert in the chosen pipeline, and a note with the score and top problems.
- After every full audit of a linked site, and on "Send latest score", the sub-account gets four custom values:
  `SEO Fix Kit score`, `SEO Fix Kit critical problems`, `SEO Fix Kit report`, `SEO Fix Kit last audit`. HighLevel offers
  them as merge fields in emails, SMS and funnels.
- The `UNINSTALL` webhook (signed with HighLevel's Ed25519 key, header `X-GHL-Signature`) deletes the tokens for that
  location, or for every location of that company on an agency uninstall.
- Agency Workspace only. With any of `GHL_CLIENT_ID`, `GHL_CLIENT_SECRET`, `GHL_APP_ID` or the sealing key missing,
  the card is hidden and every route answers "HighLevel is switching on soon."

## Worker secrets

```
npx cf workers secrets update GHL_CLIENT_ID --worker seo-fix-kit --text <client id>
npx cf workers secrets update GHL_CLIENT_SECRET --worker seo-fix-kit --text <client secret>
npx cf workers secrets update GHL_APP_ID --worker seo-fix-kit --text <app id from the app's URL>
npx cf workers secrets update GHL_WEBHOOK_PUBLIC_KEY --worker seo-fix-kit --text "<Ed25519 PEM>"
```

`GHL_WEBHOOK_PUBLIC_KEY` is the Ed25519 public key (PEM, `-----BEGIN PUBLIC KEY-----`) from HighLevel's
Webhook Integration Guide (marketplace.gohighlevel.com/docs/webhook/WebhookIntegrationGuide). Until it is set the
webhook answers 503 and nothing is deleted automatically; owners can still remove a sub-account in the card.

## Marketplace listing (paste into marketplace.gohighlevel.com, My Apps, Create App)

- App name: SEO Fix Kit
- App type: Public. Target user: Sub-account. Who can install: Agency and sub-accounts (agency bulk install on).
- Tagline: Turn SEO audits into leads, opportunities and client-ready scores inside HighLevel.
- Description:
  SEO Fix Kit audits your clients' websites and tells you exactly what to fix, in plain words, with the code to fix it.
  Connect it to HighLevel and every lead from your SEO Fix Kit audit widget arrives as a contact with an opportunity in
  the pipeline you choose, plus a note with their score and top problems, so your team can follow up while the lead is
  warm. Link each sub-account to its client's website and HighLevel always shows the latest SEO score, the number of
  critical problems and a link to the full report, as custom values you can drop into emails, SMS and funnels. Weekly
  re-audits keep those numbers current. Uninstall at any time and we delete the connection straight away.
- Category: Marketing / SEO. Pricing: Free to install (requires an SEO Fix Kit Agency Workspace).
- Redirect URL: `https://seofixkit.com/api/gohighlevel/callback`
- Webhook URL: `https://seofixkit.com/api/webhooks/gohighlevel` (events: AppInstall, AppUninstall)
- Support URL: `https://seofixkit.com/support`. Support email: the founder inbox.
- Privacy policy: `https://seofixkit.com/privacy`. Terms: `https://seofixkit.com/terms`.
- Scopes requested and why:
  - `contacts.readonly`, `contacts.write`: create or update the contact for each audit widget lead and add the audit
    note.
  - `opportunities.readonly`, `opportunities.write`: list pipelines for the settings picker and create or update the
    lead's opportunity.
  - `locations.readonly`: show the sub-account's name and website when linking it to a site.
  - `locations/customValues.readonly`, `locations/customValues.write`: write the latest score, critical count, report
    link and audit date as custom values.
  - `oauth.readonly`, `oauth.write`: on an agency install, list the sub-accounts with the app and get a token for each.
- Screenshots needed (1280x800):
  1. The SEO Fix Kit report for a client site (score and fix list).
  2. The HighLevel card in SEO Fix Kit, Alerts & API, with a sub-account linked to a site and pipeline.
  3. A HighLevel opportunity created from an audit widget lead, with the audit note open.
  4. HighLevel Settings, Custom values showing the four SEO Fix Kit values.
  5. The audit widget embedded on an agency website.
- App logo: 400x400 PNG of the SEO Fix Kit mark.

After saving, open Auth in the app settings to copy the Client ID and Client Secret, add the scopes and redirect URL
above, set the webhook URL under Advanced settings, then submit the app for review.
