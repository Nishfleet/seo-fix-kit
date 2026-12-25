# Chrome extension

The extension in `extension/` checks the page in the current tab (title, meta description, canonical, robots
noindex, H1s, viewport, lang, structured data, image alt text, nofollow internal links, Open Graph, word count,
hreflang) and links to a full audit at `/beta?url=<page>`.

## What Chrome's own AI takes from the page

Where Chrome's built-in Summarizer API is available (Chrome 138 and later, on computers that can run its on-device
model), the popup and the side panel show **Summarise with Chrome's AI** (or **Download Chrome's AI and summarise**,
because Chrome needs a click to download the model). It summarises the page's main text (first 12,000 characters) into
a few key points on the person's computer, next to what the page says it's about (its meta description, or else its
title and H1). If the two differ, the page's main point isn't clear to AI. Nothing is sent to seofixkit.com, and the
section stays hidden where the API isn't there. Code: `extension/chrome-ai.js`.

## Connect account (optional)

Signed-in users press **Connect account** in the popup. The background worker (`extension/background.js`) runs the
same OAuth 2.1 + PKCE sign-in as MCP clients through `chrome.identity.launchWebAuthFlow`: it registers itself at
`/oauth/register` with its `https://<extension-id>.chromiumapp.org/connected` return address, asks for
`scope=extension`, and swaps the code at `/oauth/token`. The key it gets has the single scope `extension` and only
opens `/api/extension/*` (every other API path answers 403). It is stored in `chrome.storage.local`, listed under
Developer API in the account, and revoked there, with **Disconnect**, or by "Sign out everywhere". It expires after 90
days and comes with no refresh token, because the extension can't use one; when it expires the popup asks the person
to connect again.

For the page in the tab, `GET /api/extension/page?url=` returns, from the owner's latest audit of that site:

- the open problems on that page (worst first; ones marked fixed or ignored are left out) and who each is assigned to;
- 28-day Google clicks for that exact URL from the connected Search Console (paid plans);
- pending AI fixes for that page, each with **Approve** (`POST /api/extension/fixes/:id`);
- **Re-check page** (`POST /api/extension/recheck`): a one-page audit that marks problems that are gone as fixed.

Unpaid accounts see the problem count and a link to plans. Sites not yet audited get a link to audit them.

## Permissions and store answers

- Permissions: `activeTab` and `scripting` (read the open page when the button is clicked), `identity` (the sign-in
  window), `storage` (keeps the key) and `sidePanel` (Keep beside the page shows the same check in Chrome's side
  panel, `extension/sidepanel.html`). No host permissions: the API answers with CORS. Because of that, the panel can
  read a tab only after the icon was clicked on it; on any other tab it asks for that click, then Check again.
- Without connecting, it sends nothing anywhere. Connected, it sends the current tab's URL to seofixkit.com to look
  up that page.
- Store privacy answers: authentication information (the SEO Fix Kit key) and the current page URL when connected;
  not sold, not used for anything else. Single purpose: check and track the SEO of the page you are viewing.

## Release

- Build the upload file: `npm run extension:zip` writes `dist-extension/seo-fix-kit-chrome-<version>.zip`.
- Publish: Chrome Web Store developer dashboard (one-time $5 registration), New item, upload the zip.
- Once the listing is live, set the Worker variable `CHROME_EXTENSION_URL` to its `https://chromewebstore.google.com/...`
  address. The help article `/docs/chrome-extension` then shows **Add to Chrome**; without it the button is hidden.
- Release: bump `version` in `extension/manifest.json`, rebuild the zip, upload it as a new package. 1.1.0 adds
  Connect account; the store asks for the new permissions to be justified (identity: sign-in; storage: keep the key). 1.2.0
  adds the side panel (sidePanel: keep the check beside the page). Uploading it is Nishant's step.
