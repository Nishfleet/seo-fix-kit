# Chrome extension

The extension in `extension/` checks the page in the current tab (title, meta description, canonical, robots
noindex, H1s, viewport, lang, structured data, image alt text, nofollow internal links, Open Graph, word count,
hreflang) and links to a full audit at `/beta?url=<page>`.

- Permissions: `activeTab` and `scripting` only. It runs when the toolbar button is clicked, reads the open page, and
  sends nothing anywhere.
- Build the upload file: `npm run extension:zip` writes `dist-extension/seo-fix-kit-chrome-<version>.zip`.
- Publish: Chrome Web Store developer dashboard (one-time $5 registration), New item, upload the zip.
- Store privacy answers: no user data collected or transmitted. Single purpose: check the SEO of the page you are
  viewing.
- Release: bump `version` in `extension/manifest.json`, rebuild the zip, upload it as a new package.
