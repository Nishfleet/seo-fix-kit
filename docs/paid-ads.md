# Paid ads

Every audit checks whether the site is ready to buy clicks, and paid reports add
the fixes an ads manager would hand over: a bid / don't-bid keyword plan, a
negative keyword list and a responsive search ad draft. No ad account, data
subscription or Google scraping is needed. Code: `shared/paid-ads.js`, tests in
`test/paid-ads.test.mjs` (property tests plus a real rendered audit).

## Site checks (every audit, all plans; teaser shows counts only)

| Check | How | Severity |
| --- | --- | --- |
| robots.txt blocks AdsBot-Google | AdsBot ignores `User-agent: *`, so only groups that name `AdsBot-Google` or `AdsBot-Google-Mobile` count | critical when ad tags run, else notice |
| A redirect drops click IDs | The homepage and its www/apex twin are fetched with `gclid`, `msclkid`, `fbclid` and `utm_*`; any the final URL lost are listed | critical with Google Ads, else warning |
| Google Ads tag without consent mode | Inline `gtag('consent','default')`, `dataLayer` consent commands or Google's consent state, read in the rendered page | warning (needs review) |
| Consent mode without v2 signals | No `ad_user_data` / `ad_personalization` | notice |
| Ad pixels with no consent tool | Meta, Microsoft UET, TikTok, LinkedIn, Pinterest, Reddit, X pixels and 14 consent tools are recognised | notice |
| Ad tags missing on some pages | Tags on the homepage but not on other rendered pages | warning |
| Homepage has no call to action (sites running ads) | No form, `tel:` link or Buy/Book/Contact/Get started style control | warning |
| No privacy policy link where data is collected | Forms or ad tags and no privacy link on any crawled page | warning |

Ad platforms are found from script URLs, ad requests the page actually fired,
pixel globals (`fbq`, `uetq`, ...) and inline snippets, so tags loaded through
Google Tag Manager count too.

## Fix outputs (paid reports, API and MCP)

- **Keyword plan.** From the site's Search Console rows (or pasted CSV) and, when
  Keyword Planner is on, its ideas with top-of-page bids. "Already winning":
  non-brand searches at position 3 or better with clicks (test pausing ads on
  them). "Worth bidding on": non-brand, not how-to, ranking past position 10 or
  not at all, buyer intent first, then by volume.
- **Negative keywords.** Jobs, learning, free/pirated and DIY searches, minus any
  word the site itself uses or that already earns it clicks (a jobs board keeps
  "jobs"). One per line; multi-word entries in quotes (phrase match).
- **Responsive search ad draft.** Up to 15 headlines (30 characters) and 4
  descriptions (90 characters) taken from the site's own title, H1, headings,
  calls to action, meta description and lead text, plus display paths from the
  top keyword, and a Google Ads Editor CSV. Nothing is invented, so claims stay
  true; review before publishing.

`GET /v1/audits/{id}/paid-ads` returns all of it with the matching issues; the
MCP tool `get_paid_ads_audit` wraps it. Without a paid plan both return counts.

## Next phases

1. Connect Google Ads (read-only use of the `adwords` scope) and Microsoft
   Advertising: wasted spend on search terms with no conversions, negatives
   mined from real search terms, Quality Score and its three parts, budget- and
   rank-limited campaigns, broad match without smart bidding, ad strength, and
   SEO/PPC overlap from Search Console joined to paid search terms. Needs the
   owner's Google Ads developer token with Basic access (the same token Keyword
   Planner uses) and the `adwords` scope added to the Google OAuth consent
   screen.
2. Apply changes (negatives, paused keywords, new ads) through the API only
   after the customer approves each change, from the report and from MCP.
