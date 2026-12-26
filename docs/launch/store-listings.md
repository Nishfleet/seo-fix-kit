# Store listings

Draft listing packs for five stores. Nothing here has been submitted. Every claim
below was checked against the code on 13 December 2026; the file to look at is named
where it matters. Store images are in `store-assets/` (`store-assets/README.md` lists
each file, its size and the form field it goes in).

Prices on every store are the live Dodo prices (`worker/lib/plan-pricing.js` reads
them from Dodo and caches them for an hour). The Fix Pack has an early-bird price for
30 days from the launch date `SEOFIXKIT_LAUNCH_DATE` (2026-12-14, `cloudflare.config.ts`):

| Plan | Price | Notes |
| --- | --- | --- |
| Free | $0 | Check any page with no account. With a free account, audit up to 1,000 pages of a site you verify and see the score and problem counts. |
| Fix Pack | $99 early-bird price until 12 January 2027, then $299; one-time, per report | Unlocks one report for good: every problem, evidence, fix files, and a rerun. From 14 December 2026 to 12 January 2027 `/pricing` shows $99 with the badge "Early bird: save 67%", "Regular price $299" and "Offer ends 12 Jan 2027" (`shared/early-bird.js`); the badge shows only while Dodo charges $99. You raise the Dodo price on 13 January 2027 (`docs/launch/README.md`). |
| Pro | $99 a month | 7-day free trial (`worker/lib/pro-trial.js`, default 7 days); checkout asks for a card. Every report unlocked. |
| Agency Workspace | $249 a month | Branded client reports, the audit widget, 25 client sites (`shared/offers.js`). |

Pro and Agency Workspace amounts live only in Dodo, not in code. Check
`https://seofixkit.com/pricing` shows these exact amounts before you paste them into
any store form. A listing that will still be up after 12 January 2027 should give the
Fix Pack as $299, or drop its price, since store reviews can take weeks.

---

## 1. Shopify App Store

### Before you submit

- [ ] Run `shopify app config link`, then `shopify app deploy` from `integrations/shopify/`. (Owner, free.)
- [ ] Set the IP allowlist in the Dev Dashboard as `docs/shopify-app-store.md` says, test it, then turn on enforcement.
- [ ] Send the Online Store Protected Scope Exemption request for `write_themes`, or take the theme scopes out before submitting.
- [ ] Check the 10 Nov 2026 submission rules (identity verification, cooldown) in the Partner Dashboard.
- [ ] Upload the app icon `store-assets/shopify/app-icon-1200.png` (1200 x 1200; the file is ready).
- [ ] Take 3 to 6 screenshots at 1600 x 900 from a development store (owner step; website screenshots are being captured into `store-assets/screenshots/`, but the Shopify ones must show the app in a store).
- [ ] Record the 2 to 3 minute screencast of install and the first audit.
- [ ] Prepare a development store with the app installed and a sign-in with no 2FA for the reviewer.
- [ ] Add an emergency email and phone in the Partner Dashboard.
- [ ] Run the automated checks and Shopify's AI self-review, then submit yourself.
- Fee: none stated in the repo docs. Review time per `docs/shopify-app-store.md`: about 3 to 8 weeks.

### Fix before submitting

- `integrations/shopify/shopify.app.toml`: `client_id = "SET_BY_SHOPIFY_APP_CONFIG_LINK"` is a placeholder. `shopify app config link` fills it; commit the real value before the deploy that goes to review.
- `integrations/shopify/shopify.app.toml`: `read_themes,write_themes` are requested. Public apps may use `themeFilesUpsert` only with an approved exemption (see `docs/shopify-app-store.md`). If the exemption is not approved before you submit, remove both scopes from the toml and `SHOPIFY_SCOPES`.
- `integrations/shopify/shopify.app.toml`: `embedded = false`. Check the current App Store requirements in the Partner Dashboard for non-embedded apps before you submit. I could not confirm from the repo whether a non-embedded app passes review today.

### Listing

- **App name** (30 characters max): `SEO Fix Kit`
- **App introduction** (100 characters max):
  `Check your store the way Google and AI crawlers see it, then apply the fixes you approve.` (89)
- **App details** (500 characters max):

  > SEO Fix Kit loads your store pages in a real browser and compares them with the raw HTML, the way Google and AI crawlers read them. It lists the problems it can prove, with the evidence for each. When you approve a fix, it writes the new title, meta description, image alt text or structured data into your store, keeps the old value so you can undo it, and reruns the check to show what is fixed. Theme files are never edited without your approval.

  (Length: about 450 characters. Recount in the form.)

- **Feature list** (80 characters each; check the form for how many it takes):
  1. `Renders each page in a real browser and compares it with the raw HTML` (69)
  2. `Writes approved titles, descriptions, alt text and structured data to your store` (80)
  3. `Previews every fix, keeps the old value and undoes it in one click` (66)
  4. `Reruns the check so you can see which problems are gone` (55)
- **Pricing in the listing** (billed through Shopify at the same prices, per `docs/shopify-app-store.md`; Shopify reads them from the Dodo products):
  - Free: check pages and see your score and problem counts.
  - Fix Pack: $299 one-time, per report. Review takes weeks, so the listing will go live after the early bird ends on 12 January 2027; if it is approved before then, Shopify charges the $99 early-bird price until you raise the Dodo price on 13 January.
  - Pro: $99 every 30 days, 7-day free trial.
  - Agency Workspace: $249 every 30 days.
- **Category**: Marketing and conversion, then the SEO category the form offers.
- **Search terms** (check the form for the limit): `seo audit`, `ai search`, `structured data`, `meta description`, `alt text`
- **Support URL**: `https://seofixkit.com/support`
- **Support email**: `support@seofixkit.com`
- **Privacy policy URL**: `https://seofixkit.com/privacy`

### Data and privacy answers (from the code)

- **Scopes requested** (`integrations/shopify/shopify.app.toml`): products, files, content, online store pages, themes, online store navigation, translations, read and write for each.
- **Customer data**: none. The app asks for no customer, order or checkout scopes, so it does not touch protected customer data.
- **Store data read at install**: the shop's name, email and primary domain (`docs/shopify-app-store.md`, install step 2).
- **What it writes**: only fixes the merchant approved (titles, descriptions, alt text, structured data, robots.txt when the exemption is approved, translated SEO fields once `SHOPIFY_TRANSLATION_WRITES` is on). Each apply keeps a snapshot and can be undone (`docs/cms-fixes.md`).
- **Tokens**: expiring offline tokens (`expiring: 1`), refreshed inside `loadConnection`.
- **Compliance webhooks**: `customers/data_request`, `customers/redact` and `shop/redact` are subscribed. On `app/uninstalled` and `shop/redact` the app ends the store's Shopify plans and deletes the store connection (`worker/routes/cms-fixes.js`, `shopifyWebhook`).
- **Billing**: Shopify Billing API (`appPurchaseOneTimeCreate`, `appSubscriptionCreate`).

### Assets

| Asset | Size | Where it comes from |
| --- | --- | --- |
| App icon | 1200 x 1200 (per `docs/shopify-app-store.md`) | `store-assets/shopify/app-icon-1200.png` (done; built by `npm run store:assets`) |
| Screenshots, 3 to 6 | 1600 x 900 (per `docs/shopify-app-store.md`) | Owner step: capture from a development store: report, fix preview, applied fix, rerun |
| Screencast | 2 to 3 minutes | Install and first audit |
| Feature image | check the store's form | Optional |

---

## 2. WordPress.org plugin

The plugin is generated from `shared/fix-apply/wordpress-plugin.js` (version
`1.15.0`). `https://seofixkit.com/downloads/seo-fix-kit-connector.zip` serves the published
copy (`docs/wordpress-org.md`, "Publishing").
Note that `plugins/seofixkit/` is the Claude Code plugin, not the WordPress plugin.

### Before you submit

- [ ] Sign in at wordpress.org and set `Contributors:` to your exact wordpress.org username.
- [x] A WordPress.org build without the self-update code exists: run `npm run wordpress:zip -- --wordpress-org`, which writes `dist-wordpress/seo-fix-kit-connector-1.15.0-wordpress-org.zip` (tested in `test/cms-fixes-flow.test.mjs`).
- [ ] Upload that zip (not the one from `/downloads/`) at `https://wordpress.org/plugins/developers/add/` yourself.
- [ ] Answer the review email.
- [ ] After approval: commit to SVN `trunk`, copy to `tags/1.15.0`, and copy `store-assets/wordpress/banner-772x250.png`, `banner-1544x500.png`, `icon-128x128.png` and `icon-256x256.png` into the SVN `assets/` folder (beside `trunk`, not inside it).
- Fee: none. Review time per `docs/wordpress-org.md`: usually 1 to 4 weeks.

### Fix before submitting

- Open: `shared/fix-apply/wordpress-plugin.js`, readme: `Contributors: seofixkit` is a guess. It must be your wordpress.org username, exactly, case sensitive.
- Done: the `--wordpress-org` build leaves out the `Update URI` header, the `update_plugins_seofixkit.com` and `pre_set_site_transient_update_plugins` filters and their handlers. The zip served at `/downloads/` keeps them, so upload only the `--wordpress-org` zip.
- Done: `Tested up to: 7.2`. WordPress 7.2 was released on 8 December 2026 (https://wordpress.org/download/releases/).
- Done: the External services section has one "Applying fixes" bullet (`test/cms-fixes-flow.test.mjs` checks each service is listed once).
- Done: the plugin header, the readme Description and the FAQ all name Yoast SEO, Rank Math, SEOPress, All in One SEO and The SEO Framework, the five the code writes into (`test/cms-fixes-flow.test.mjs` checks them against the PHP).
- Done: banner and icon files are in `store-assets/wordpress/` (sizes below).
- Open: the readme has no `== Screenshots ==` section. Add one with a caption per `screenshot-N.png` when you upload screenshots.

### Listing (readme.txt)

- **Plugin name**: `SEO Fix Kit Connector` (slug `seo-fix-kit-connector`)
- **Short description** (150 characters max; this is the line under the header block):
  `Check your SEO score for Google and AI search from wp-admin, then apply the fixes you approve and undo them in one click.` (121, already in the readme)
- **Long description**: use the readme's `== Description ==` as it stands. It is accurate to the plugin code.
- **Tags** (5 at most are shown): `seo, audit, schema, meta description, ai search` (already 5)
- **Requires at least**: 5.6. **Requires PHP**: 7.4 (plugin header).
- **License**: GPLv2 or later.
- **Support**: the plugin's wordpress.org support forum once listed; `https://seofixkit.com/support` meanwhile.

### Data and privacy answers (from the readme's External services section)

- Nothing is sent before an administrator presses "Check my home page"; then only the home page address goes to `https://seofixkit.com/api/public-check`.
- The live content score sends the search term, site host, post title and content to `https://seofixkit.com/v1/content-briefs`, only after an editor saves their own API key.
- Fixes are written by SEO Fix Kit calling the plugin's REST routes with an Application Password the owner creates and can revoke.
- The Search Console widget and Google Analytics tag are off until switched on.
- The 404 log stores path, hit count and referrer, no IP address.
- `uninstall.php` ships in the zip (`worker/routes/cms-fixes.js`, `downloadWordPressPlugin`).
- Terms `https://seofixkit.com/terms`; privacy `https://seofixkit.com/privacy`.

### Assets (SVN `assets/` folder, after approval)

| Asset | File |
| --- | --- |
| Banner | `store-assets/wordpress/banner-772x250.png`, and `store-assets/wordpress/banner-1544x500.png` for high-DPI |
| Icon | `store-assets/wordpress/icon-128x128.png` and `store-assets/wordpress/icon-256x256.png` |
| Screenshots | Owner step: `screenshot-1.png` and so on, with matching captions in a `== Screenshots ==` section of the readme (the readme has none yet). Take them from wp-admin with the plugin installed; website screenshots are being captured into `store-assets/screenshots/`. |

---

## 3. Chrome Web Store

Extension source: `extension/` (manifest version 3, version `1.2.0`).

### Before you submit

- [ ] Register as a Chrome Web Store developer yourself. **Fee: one-time $5.**
- [ ] Run `npm run extension:zip` to build `dist-extension/seo-fix-kit-chrome-1.1.0.zip` (the manifest description is already within the limit).
- [ ] Upload the promo tiles from `store-assets/chrome/` (the files are ready) and take 1 to 5 screenshots (owner step).
- [ ] Fill in the privacy tab and permission justifications (answers below), then submit yourself.
- [ ] Once live, set the Worker variable `CHROME_EXTENSION_URL` to the store address so `/docs/chrome-extension` shows Add to Chrome.
- Review time: not stated in the repo docs.

### Fix before submitting

- Done: `extension/manifest.json` `description` is 132 characters, the Chrome Web Store limit (`test/chrome-extension.test.mjs` checks it).
- Done: `extension/icons/icon-128.png` is 96 x 96 artwork with 16 px of transparent padding, as the store asks.
- Done: the small and marquee promo tiles are in `store-assets/chrome/`.
- Open: no screenshots yet (owner step, below).

### Listing

- **Name** (from the manifest, 75 characters max): `SEO Fix Kit: page SEO check`
- **Summary** (the manifest description, 132 characters max): taken from the manifest:
  `Check a page's title, description, canonical, noindex, headings, schema and alt text. Sign in for its problems, clicks and AI fixes.` (132)
- **Detailed description**:

  > Check the SEO of the page you're on in one click. SEO Fix Kit reads the open tab and shows its title, meta description, canonical, robots noindex, headings, viewport, language, structured data, image alt text, nofollow internal links, Open Graph tags, word count and hreflang.
  >
  > For a full audit, the popup links to SEO Fix Kit, which renders every page in a real browser and compares it with the raw HTML, the way Google and AI crawlers read it.
  >
  > If you have an SEO Fix Kit account, press Connect account to see, for the page in the tab: the open problems from your latest audit and who each is assigned to, Google clicks for that page from your connected Search Console on paid plans, pending fixes you can approve, and a one-page recheck that marks fixed problems as fixed.
  >
  > Without connecting, the extension sends nothing to SEO Fix Kit.

- **Category**: Developer Tools (under Productivity in the current store taxonomy; check the form).
- **Language**: English.
- **Homepage**: `https://seofixkit.com/`
- **Support URL**: `https://seofixkit.com/support`
- **Privacy policy URL**: `https://seofixkit.com/privacy`

### Privacy tab answers (from `extension/` and `docs/chrome-extension.md`)

- **Single purpose**: check and track the SEO of the page you are viewing.
- **Permission justifications**:
  - `activeTab`: read the open page only when you click the button.
  - `scripting`: run the page check in the open tab when you click the button.
  - `identity`: open the SEO Fix Kit sign-in window when you press Connect account (`chrome.identity.launchWebAuthFlow`).
  - `storage`: keep the SEO Fix Kit key in `chrome.storage.local`.
  - `sidePanel`: show the same page check in Chrome's side panel when you press Keep beside the page, so it stays open while you read the page.
  - Host permissions: none requested.
- **Remote code**: No. The popup and the side panel load only `popup.js` from the package (`extension/popup.html`, `extension/sidepanel.html`).
- **Data collected**: tick **Authentication information** (the SEO Fix Kit key, when connected). The extension also sends the URL of the page in the tab to `seofixkit.com` when connected (`extension/popup.js`, `/api/extension/page?url=`). `docs/chrome-extension.md` treats this as part of the lookup; ticking **Web history** as well is the cautious answer. Decide this yourself.
- **Network requests to the site you are viewing**: the check sends a `HEAD` request to the page and reads that site's `/robots.txt` from the page itself (`extension/collect.js`). Nothing goes to SEO Fix Kit unless you connect.
- **Certifications**: data is not sold, not used or transferred for purposes unrelated to the single purpose, and not used for creditworthiness or lending. You tick these yourself.

### Assets

| Asset | Size | Source |
| --- | --- | --- |
| Store icon | 128 x 128 | `extension/icons/icon-128.png` (packed in the zip) |
| Screenshots, 1 to 5 | 1280 x 800 or 640 x 400 | Owner step: capture the popup on a real page, unconnected and connected. Website screenshots are being captured into `store-assets/screenshots/`; the popup ones must be taken in Chrome. |
| Small promo tile | 440 x 280 | `store-assets/chrome/promo-small-440x280.png` |
| Marquee promo tile | 1400 x 560 | `store-assets/chrome/promo-marquee-1400x560.png` (optional field) |

---

## 4. MCP and AI directories

Covers the official MCP Registry (`server.json`), Anthropic's Claude connector
directory and OpenAI's ChatGPT app directory. Submission steps are in
`docs/ai-directories.md`.

### Before you submit

- [ ] MCP Registry: publish `server.json` yourself with the registry's publisher tool, signed in to GitHub as `Nishfleet` (the `io.github.Nishfleet/...` name needs that account). Free.
- [ ] Claude directory: needs a paid claude.ai plan as an organization owner or admin. Submit from the admin settings yourself.
- [ ] ChatGPT: finish OpenAI organization identity verification, set `OPENAI_APPS_CHALLENGE`, verify the domain, then submit yourself.
- [ ] Create a reviewer account with `/admin/reviewer-access` (see `docs/ai-directories.md`) using a mailbox you control.
- [ ] Capture the five screenshots at 1280 x 800 (owner step; list in `docs/ai-directories.md`; website screenshots are being captured into `store-assets/screenshots/`, but these must show Claude and ChatGPT).
- Fees: none stated in the repo docs. Review times: not stated.

### Fix before submitting

- Done: `docs/ai-directories.md` states the real tool count, 138 (`test/ai-directories.test.mjs` checks it against `tools/list`). Its annotations table is a selection; any tool list you paste into a form should come from `/.well-known/mcp/server-card.json` on production.
- Done: the long description and the Data handling "Writes" answer in `docs/ai-directories.md` now list the real write tools: 76 that are not read-only, 12 of them destructive (`test/ai-directories.test.mjs` keeps both lists in sync with `tools/list`).

### Listing

- **Name**: `SEO Fix Kit`
- **MCP Registry description** (100 characters max, tested in `test/core-api-flow.test.mjs`):
  `Real-browser SEO audits with fixes, plus your own Search Console data. Browser sign-in.` (already in `server.json`)
- **Claude and ChatGPT short description** (under 100 characters):
  `Check how Google and AI crawlers see your site, get the fix, and rerun to prove it.` (83)
- **Long description**: use the one in `docs/ai-directories.md`, Listing. It names the 12 destructive tools and is kept in sync with the server by a test, so it is not copied here.

- **Category**: Marketing, SEO, Developer tools.
- **Auth**: OAuth 2.1 with PKCE and dynamic client registration; no client secret.
- **Server URL**: `https://seofixkit.com/mcp`
- **Documentation**: `https://seofixkit.com/docs#api`; MCP setup in `docs/mcp-and-api.md`.
- **Privacy**: `https://seofixkit.com/privacy`. **Terms**: `https://seofixkit.com/terms`. **Support**: `https://seofixkit.com/support`. **Security**: `https://seofixkit.com/security`.
- **Example prompts**: the first three from each section of `https://seofixkit.com/ai-prompts` (`shared/mcp-prompts.js`).

### Data and privacy answers

Use the "Data handling answers" in `docs/ai-directories.md`. The key facts, all from
that file and `/privacy`:

- The server receives tool arguments only, never the conversation.
- API keys are stored as SHA-256 hashes and revoked under Developer API.
- Reports expire after 30 days; 12 months on Pro and Agency Workspace, and Fix Pack reports are kept. Error logs: 7 days.
- No model training on customer data.
- Subprocessors: Cloudflare and Dodo Payments; full list at `/dpa`.

### Assets

| Asset | Size | Source |
| --- | --- | --- |
| Logo | 512 x 512 PNG, plus SVG | `store-assets/directories/logo-512.png`, `store-assets/directories/logo.svg` |
| Screenshots, 5 | 1280 x 800 (per `docs/ai-directories.md`) | Owner step: capture from the reviewer account as listed there |

---

## 5. GitHub Marketplace action

Source: `integrations/github-action/` (`action.yml`, `dist/index.js`, `README.md`,
`examples/seo-check.yml`, `package.json` version `1.0.0`).

### Before you submit

- [ ] Create a separate public repo (for example `Nishfleet/seofixkit-action`) with `action.yml` at its root and no workflow files.
- [ ] Copy `action.yml`, `package.json`, `README.md`, `dist/` and `examples/` into it, then tag `v1.0.0` and `v1`.
- [ ] Turn on 2FA on the GitHub account.
- [ ] Draft a release from `v1.0.0`, tick "Publish this Action to the GitHub Marketplace", read and accept the agreement yourself, pick the categories, publish.
- [ ] After it is listed, change `uses:` in the README and `examples/seo-check.yml` to the new repo.
- Fee: none. Review time: not stated in the repo docs.

### Fix before submitting

- `integrations/github-action/README.md` and `examples/seo-check.yml`: `uses: Nishfleet/seo-fix-kit/integrations/github-action@main` must point at the new repo (`Nishfleet/seofixkit-action@v1`) in the copy you publish, or Marketplace users will be sent to the monorepo path.
- `integrations/github-action/action.yml`: the Marketplace needs a name no other action uses. `SEO Fix Kit regression check` looks unique, but the release form checks it.
- No blockers found in `action.yml` itself: it has `name`, `description` (79 characters), `author`, and valid `branding` (`icon: search`, `color: green`), and `runs.using: node24` with `dist/index.js` present.

### Listing

- **Name** (from `action.yml`): `SEO Fix Kit regression check`
- **Description** (from `action.yml`, keep it short; check the form for the limit):
  `Check your preview deploy for new SEO problems and comment on the pull request.`
- **README** (the Marketplace page): use `integrations/github-action/README.md`. Suggested opening line to add at the top of the published copy:

  > Catch SEO problems before you merge. On every pull request, this action checks your preview deploy against your live site with SEO Fix Kit, fails the check when the change adds problems at the level you choose, and keeps one comment up to date with what is new and what got fixed.

- **Primary category**: Continuous integration. **Secondary**: Code quality (check the form's list).
- **Requirements to state in the README**: an SEO Fix Kit API key (created under Developer API); per-key limits of 60 checks an hour, 500 a day and 20 an hour per site; up to 25 pages a run (`docs/github-action.md`).
- **Data**: the action sends each preview and production URL to `POST /v1/page-check` with the user's key, and posts a pull request comment with the token it is given. Nothing else.
- **Support**: `https://seofixkit.com/support`

### Assets

The Marketplace uses the `branding` icon and colour from `action.yml`. No image
uploads are needed.
