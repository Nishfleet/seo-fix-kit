# Launch kit

Drafts for the SEO Fix Kit launch on Monday 14 December 2026 (`docs/launch-plan.md`).
Everything here is a draft. Nothing has been submitted, posted or sent. Nishant does
every submission, post and message himself, from his own accounts.

## Before you submit or send anything

- [ ] Open `https://seofixkit.com/pricing` and confirm: Free; Fix Pack $99 one-time per report, with the line "Early bird: save 67% Regular price $299. Offer ends 12 Jan 2027." (shown from 14 December 2026 to 12 January 2027, and only while Dodo charges $99); Pro $49.99 a month with a 7-day free trial (checkout asks for a card); Agency Workspace $149.99 a month. All amounts come from Dodo, cached for an hour (`worker/lib/plan-pricing.js`); the early-bird dates come from `SEOFIXKIT_LAUNCH_DATE` (`shared/early-bird.js`).
- [ ] Confirm the GitHub pull request row shows on `/pricing` before any copy mentions pull requests (it appears only when the GitHub App is configured).
- [ ] Clear the items still marked Open under "Fix before submitting" in `store-listings.md` (the rest are done on this branch).
- [ ] Store images are in `store-assets/` (`store-assets/README.md` says which file goes in which form field). Screenshots are still yours to take; website screenshots are being captured into `store-assets/screenshots/`.
- [ ] Any copy that quotes the Fix Pack price says "$99 early-bird price until 12 January", or leaves the price out. After 12 January it is $299.
- [ ] Create each account, accept each set of terms and pay each fee yourself. The only fee in this kit is the Chrome Web Store's one-time $5 developer registration.
- [ ] Keep the product name "SEO Fix Kit" everywhere.
- [ ] No ranking, traffic, indexing or AI-citation promises anywhere.

## 13 January 2027: end the early-bird price in Dodo (owner)

The early-bird offer's last day is 12 January 2027. At 00:00 UTC on 13 January (05:30
IST) the site stops showing the early-bird line, but checkout charges whatever the Dodo
product says, and `/pricing` shows that price. Until you raise it to $299, the Fix Pack
still sells at $99, now without the badge. Do this early on 13 January:

1. Sign in to the Dodo Payments dashboard in live mode and open Products.
2. Open the Fix Pack product (its ID is the `DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID` secret),
   edit its price from $99 (the early-bird price, which ended on 12 January) to $299,
   keep it one-time and in USD, and save. Dodo lets you
   edit a product's price at any time (the pricing type can't change); the new price
   applies to new purchases ([Dodo: Products](https://docs.dodopayments.com/features/products)).
   The repo docs don't name Dodo's exact buttons beyond Products, so follow the dashboard
   from there.
3. If the regional products are set (`docs/regional-pricing.md`), edit them the same way:
   Fix Pack (T1) from $39 to $119, and Fix Pack (T2) from $59 to $179
   (`DODO_SEOFIXKIT_PRODUCT_FIX_PACK_T1_ID` and `_T2_ID`; the numbers are `PRICE_TIERS`
   in `shared/regional-pricing.js`).
4. Within an hour (the site caches Dodo prices for 3,600 seconds), open
   `https://seofixkit.com/pricing` in a private window and confirm the Fix Pack shows
   $299 and no early-bird line. Shopify Billing reads the same Dodo price
   (`docs/shopify-app-store.md`), so it changes too.
5. Update any directory or store listing that still says $99.

## Files

- `store-listings.md`: listing packs for the Shopify App Store, WordPress.org, Chrome Web Store, MCP and AI directories, and the GitHub Marketplace, with blockers to fix first.
- `directories.md`: copy for AlternativeTo, SaaSHub, G2, Capterra, Directree and SaaS Hive.
- `launch-posts.md`: Product Hunt, Show HN, Indie Hackers, LinkedIn and X.
- `outreach.md`: one personal message to each of the 19 prospects in `docs/market.md`, plus a follow-up.
- `search-console-and-bing.md`: verify seofixkit.com in Google Search Console and Bing Webmaster Tools, submit the sitemap, and connect both inside SEO Fix Kit.

## Positioning used throughout

- Hero question: Can Google and AI answers read your site?
- Subline: We check your site the way Google and AI crawlers see it, write the fix into your code or CMS, and rerun to prove it worked. Your fixes stay if you cancel.
- Lead audience: JavaScript-heavy and AI-builder sites (Lovable, Bolt, Replit, v0 style client-rendered apps).
- Free line: Check any page free, no sign-up. Create a free account to audit up to 1,000 pages of a site you verify. Pay when you want every fix and a rerun that proves it worked.

The code limits free audits beyond one page to verified sites (`shared/crawl-depth.js`,
`worker/lib/plan-pricing.js`), so "of a site you verify" is added to the free line.

## Items

| Item | Where it goes | Fee | Review time (from repo docs) | Status |
| --- | --- | --- | --- | --- |
| Search Console and Bing Webmaster Tools | search.google.com/search-console, bing.com/webmasters (`search-console-and-bing.md`) | Free | Google: up to 2 to 3 days for DNS (Google's help) | not done |
| Shopify app listing | Shopify Partner Dashboard, App Store submission | None stated | About 3 to 8 weeks (`docs/shopify-app-store.md`) | draft, not submitted |
| WordPress plugin | wordpress.org/plugins/developers/add | Free | Usually 1 to 4 weeks (`docs/wordpress-org.md`) | draft, not submitted |
| Chrome extension | Chrome Web Store developer dashboard | $5 one-time registration | Not stated | draft, not submitted |
| MCP Registry entry | Official MCP Registry, from `server.json` | Free | Not stated | draft, not submitted |
| Claude connector | Claude connector directory (claude.ai admin settings) | None stated (needs a paid claude.ai plan) | Not stated | draft, not submitted |
| ChatGPT app | OpenAI Platform dashboard, Apps | None stated | Not stated | draft, not submitted |
| GitHub Action | GitHub Marketplace, via a release on a new public repo | Free | Not stated | draft, not submitted |
| AlternativeTo | alternativeto.net, Suggest new application | Free | Not stated | draft, not submitted |
| SaaSHub | saashub.com/submit | Free | Not stated | draft, not submitted |
| G2 | g2.com/products/new | Free listing | Not stated | draft, not submitted |
| Capterra | G2 Digital Markets account | Free listing | Not stated | draft, not submitted |
| Directree | directree.io/submit | Free | Not stated | draft, not submitted |
| SaaS Hive | saashive.com/join-as-founder | Free | Not stated | draft, not submitted |
| Product Hunt launch | producthunt.com, scheduled for 14 Dec | Free | Goes live 13:31 IST (`docs/launch-plan.md`) | draft, not submitted |
| Show HN | news.ycombinator.com | Free | None | draft, not submitted |
| Indie Hackers post | indiehackers.com | Free | None | draft, not submitted |
| LinkedIn post | Nishant's LinkedIn | Free | None | draft, not submitted |
| X post | Nishant's X account | Free | None | draft, not submitted |
| Founder outreach, 19 messages | Personal email or DM, or each site's contact page; at most 10 a day | Free | None | draft, not submitted |
