# Reports and Fix Pack

A signed-in owner opens a saved report, filters its problems by severity, jumps from a top fix to its proof, and buys a Fix Pack that the report then shows as paid.

## Sub-features

- `report-list` `/beta/reports` lists the report with its problem counts.
- `report-filter` the `Filter problems by severity` group narrows the list.
- `report-jump` a `Fix these first` link opens that problem's evidence.
- `fixpack-buy` `Buy Fix Pack` opens checkout, and the report shows `Payment confirmed` after payment.
- `competitor-playbook` the Insights tab's `What brings your competitors their search traffic` panel takes an Ahrefs or Semrush Top Pages export and shows page groups, gaps and a content calendar.
- `report-downloads` the fix files zip, `Download Excel`, `Download brief` and the `This list` CSV and Excel exports, named after the site and audit day.
- `fixpack-github-pr` after payment, `Connect GitHub` then `Open pull request` puts the fix files on a new branch of the owner's repo.

## How to get to it (user POV)

- Sign in, choose `Reports`, then a report row.

## Driving it with Playwright

Preconditions:

- `npm run build` has run. Test server only. The spec seeds a report with `POST /__e2e/reports`.

- **Read and filter a report.** Run `npx playwright test e2e/account.spec.mjs -g "report lists every problem" --project desktop --trace on --output verify-evidence/$RUN_ID`. The heading `All problems (6)` shows 6 rows. `Warnings` leaves 2 rows. `Missing H1 on /pricing` reopens `All` and shows its `Evidence`.
- **Buy a Fix Pack.** Run `npx playwright test e2e/payments.spec.mjs --project desktop --trace on --output verify-evidence/$RUN_ID`. `Buy Fix Pack` opens `Dodo test checkout`. After the fake payment, the report shows `Payment confirmed`.
- **Fixes as a pull request.** Run `npx playwright test e2e/payments.spec.mjs -g "GitHub" --project desktop --trace on --output verify-evidence/$RUN_ID`. GitHub's install page is replaced by a redirect back to `/api/github/callback`; the test server fakes api.github.com. The report shows `GitHub is connected.`, then `Pull request #N is open on acme/widgets-site.`; `/__e2e/github/pulls?report=<report id>` returns the PR the Worker sent for that report, with the tree it committed.

- **Downloads open cleanly.** Run `EVIDENCE_DIR=verify-evidence/$RUN_ID/files npx playwright test e2e/files-exports.spec.mjs --project desktop`. The zip is `seo-fix-kit-acme-widgets-example-2026-10-12.zip`, its README says `Made from your audit on 12 Oct 2026` and lists every file, every CSV starts with a UTF-8 byte order mark, and the Excel files have a header filter. `EVIDENCE_DIR` keeps a copy of each file.

- **Competitor playbook.** Run `npx playwright test e2e/account.spec.mjs -g "Top Pages export" --project desktop --trace on --output verify-evidence/$RUN_ID`. Uploading a UTF-16 export shows `comes from 10 glossary pages under /glossary/` and a calendar table with 10 rows; `Add to calendar` downloads `content-calendar.ics`. The test server has no R2, so the saved upload does not survive a reload there.

## Gotchas

- Checkout uses the test server's fake Dodo (`/__e2e/dodo/pay`). Real payments are never driven locally.
- GitHub is faked the same way inside `e2e/server.mjs`; the GitHub panel hides itself when the four `GITHUB_APP_*` secrets are absent.
- Paid perks (branded reports, report domains, audit widget) unlock only for a non-test paid order.
