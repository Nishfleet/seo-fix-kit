# Search Console and Bing Webmaster Tools for seofixkit.com

Owner steps, in order. Each is free. DNS for seofixkit.com is in Cloudflare, so the DNS
step is yours: nothing in this repo or its deploys touches DNS.

1. Verify the Domain property in Google Search Console (DNS TXT record).
2. Add the site to Bing Webmaster Tools by importing it from Search Console.
3. Submit the sitemap to both.
4. Connect both inside SEO Fix Kit, so its own reports on seofixkit.com use the real data.

## 1. Google Search Console: Domain property, verified by DNS

Use a Domain property, not a URL-prefix one. It covers `https://seofixkit.com`,
`https://www.seofixkit.com`, every other subdomain, and http as well as https, and DNS
is the only way to verify it
([Add a property](https://support.google.com/webmasters/answer/34592?hl=en),
[Verify your site ownership](https://support.google.com/webmasters/answer/9008080?hl=en)).

1. Open `https://search.google.com/search-console`, signed in with the Google account
   that should own the property.
2. Open the property selector (top left), click **+ Add property**, choose **Domain**,
   type `seofixkit.com` (no `https://`, no `www.`, no path) and continue.
3. Search Console shows the DNS verification dialog with a TXT value of the form
   `google-site-verification=...`. Leave **Select record type** on **TXT**.
4. If the dialog lists your DNS provider with a **Start verification** button, Google can
   add the record for you after you sign in to the provider, and verification is then
   immediate (Google's help, above). Google does not say which providers it offers this
   for, and Cloudflare's Domain Connect page does not name Google
   ([Cloudflare: Domain Connect](https://developers.cloudflare.com/dns/reference/domain-connect/)),
   so it may not appear. If Cloudflare is offered, use it, then check in Cloudflare that
   a TXT record at `seofixkit.com` was added and nothing else changed. If it is not
   offered, or another provider is shown, choose **Any DNS provider** and do step 5.
5. Add the record by hand in Cloudflare
   ([Create DNS records](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-dns-records/),
   [zone apex](https://developers.cloudflare.com/dns/manage-dns-records/how-to/create-zone-apex/)):
   - Cloudflare dashboard, pick the account and `seofixkit.com`, then **DNS** >
     **Records** > **Add record**.
   - **Type**: `TXT`. **Name**: `@` (the root domain). **Content**: the whole
     `google-site-verification=...` value from Search Console. **TTL**: Auto. Save.
   - Add a new TXT record. Don't edit or delete any existing record: other TXT records at
     the root (mail, other verifications) must stay.
6. Back in Search Console, click **Verify**. Google's help says a hand-added record can
   take up to two or three days to be served, so if it fails, try again a day later.
7. Keep the TXT record for good: Google's help says to leave it in place to stay
   verified.

## 2. Bing Webmaster Tools: import from Search Console

Once Search Console shows the property as verified:

1. Open `https://www.bing.com/webmasters` and sign in.
2. On the My Sites page, click **Import** (a new account's first screen also offers to
   import your sites from Google Search Console).
3. Sign in to the same Google account and click **Allow**. Bing asks to read your list of
   verified Search Console sites and their sitemaps.
4. Tick `seofixkit.com` and click **Import**.

Imported sites count as verified, and their sitemaps come along. Bing keeps checking
ownership against Search Console, so if you later revoke Bing's Google access, verify
another way (Bing also accepts a DNS TXT record, a meta tag or an XML file). Data can
take up to 48 hours to appear. Sources:
[Bing: import sites from Search Console](https://blogs.bing.com/webmaster/2019/9/Import-sites-from-Search-Console-to-Bing-Webmaster-Tools/)
(2019, the import flow) and
[Bing: start using Bing Webmaster Tools](https://blogs.bing.com/webmaster/2025/6/Start-Using-Bing-Webmaster-Tools-to-Improve-Your-Site-Visibility/)
(2025, current verification options). Bing's own help pages need JavaScript and could
not be read for this doc, so button labels may differ slightly.

## 3. Submit the sitemap

The site serves one sitemap, not a sitemap index:

- `https://seofixkit.com/sitemap.xml` (`app.get("/sitemap.xml")` in `worker/index.js`,
  built by `rootSitemap` in `shared/root-sitemap.js`; every URL in it is on
  `https://seofixkit.com`).
- `https://seofixkit.com/robots.txt` already ends with
  `Sitemap: https://seofixkit.com/sitemap.xml` (`ownRobotsTxt` in
  `shared/ai-access-policy.js`), so both engines can find it on their own. Submitting it
  makes them read it now and shows its status.

Google ([Sitemaps report](https://support.google.com/webmasters/answer/7451001?hl=en)):

1. Optional check first: paste `https://seofixkit.com/sitemap.xml` into the URL
   Inspection bar at the top of Search Console, click **Test live URL**, and confirm
   the page fetch is successful.
2. In the `seofixkit.com` property, open the **Sitemaps** report (left menu, under
   **Indexing**).
3. Under **Add a new sitemap**, enter `https://seofixkit.com/sitemap.xml` (or just
   `sitemap.xml` if the box already shows the domain) and click **Submit**.
4. The status should read **Success**. **Couldn't fetch** or **Has errors**: click the
   row for details.

Bing: if the import brought the sitemap over, it is already listed under **Sitemaps**.
Otherwise open the **Sitemaps** menu in Bing Webmaster Tools and submit
`https://seofixkit.com/sitemap.xml` there.

## 4. Connect both inside SEO Fix Kit

SEO Fix Kit has both connections on its **Sites** page (`https://seofixkit.com/beta/sites`).
Each needs an account that a Fix Pack, Pro or Agency Workspace covers; without one the
cards show **Unlock with a paid plan**.

First add the site to your account: on **Sites**, **Add a site**, enter
`seofixkit.com`. Connecting Google with its Search Console property verifies it, so no
SEO Fix Kit record is needed (help article `/docs/verify-site`).

Google (help article `/docs/google-search-console`; setup in `docs/google-connect.md`):

1. Find the **Google data** card and click **Connect Google**.
2. Sign in with the Google account that owns the Search Console property and approve
   read-only access. Submitting sitemaps from SEO Fix Kit is a separate, optional
   permission and is off until `GOOGLE_SITEMAP_SCOPE_READY` is set.
3. Under `seofixkit.com`, click **Change**, pick the Search Console property (a Domain
   property is listed as `sc-domain:seofixkit.com`) and, if you use it, the GA4
   property, then **Save**.

The Google card only shows once `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`
and `GOOGLE_TOKEN_KEY` are set in production (`docs/google-connect.md`, "Owner setup").
If the card is missing, that setup comes first.

Bing (help article `/docs/bing-webmaster-tools`):

1. In Bing Webmaster Tools, open **Settings** > **API access** and copy the API key.
2. In SEO Fix Kit, on **Sites**, find **Backlinks from Bing Webmaster Tools**, paste the
   key into **Bing Webmaster API key** and click **Save key**.
3. The card confirms which verified Bing sites the next audit will use. If it lists
   none, the import in step 2 above has not finished yet.

The Bing card only shows once `GOOGLE_TOKEN_KEY` is set (the key is sealed with it,
`bingConfigured` in `worker/lib/bing-webmaster.js`).

Then run an audit of `seofixkit.com`: it pulls the Search Console data and the Bing
backlinks.
