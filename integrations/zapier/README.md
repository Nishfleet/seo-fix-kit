# SEO Fix Kit for Zapier

Triggers: Audit Finished, Audit Failed, Page Broke Since Last Audit, Search Clicks Dropped, Fixed Problem Came Back (REST hooks on
`POST/DELETE /v1/webhooks`). Action: Start Audit (`POST /v1/audits`). Search: Find Latest Audit (`GET /v1/audits`).
Auth: an SEO Fix Kit API key sent as `Authorization: Bearer`.

Publish from this folder (needs a Zapier developer account):

```sh
npm install
npx zapier-platform-cli login
npx zapier-platform-cli register "SEO Fix Kit"
npx zapier-platform-cli push
```

Then test it in the Zapier editor and submit it for public review from the developer dashboard.
