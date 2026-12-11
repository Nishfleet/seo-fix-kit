# Post stack: share each keyword's page on the customer's own channels

SEOs post a "stack" per keyword: a LinkedIn post, a Facebook Page post, a
public Google Doc, a GitHub Gist, a YouTube community post, a post in their own
subreddit and an Instagram post, then push the URLs to an indexing service.
Post stacks build the useful, policy-safe version of that for paying customers.

## What it does

For one keyword (picked by hand or from tracked keywords not yet in the top 3):

1. Finds the customer's page for it (the URL that ranks, else the best title/H1
   match, else the home page).
2. One Claude call writes a different post per channel (LinkedIn, Facebook Page,
   Google Doc, GitHub Gist, YouTube community, own subreddit, Instagram; Medium
   and X optional). Each has its own angle, the channel's length limit, and a
   UTM-tagged link (`utm_source=<channel>&utm_medium=social&utm_campaign=post-stack`).
   Instagram says "link in bio". Costs $0.05 of the plan's monthly AI allowance.
3. Every draft is checked: length, link present, keyword used at most 2 times
   (4 in long posts), at most 5 hashtags, Reddit discloses the brand, and no two
   drafts (or a draft and the page itself) share more than 35% of their
   three-word phrases.
4. The customer posts from their own accounts (Copy text plus a prefilled
   composer link where the channel supports one) and pastes the URL back. URLs
   must be on that channel's site.
5. "Check posts are live" opens each posted URL (robots.txt honoured) and saves
   live, live without the link, noindex, removed, or behind a login wall.
6. Saved Google results from rank tracking show when a post itself ranks for the
   keyword. No new Google calls, no scraping.
7. Indexing: the customer's own target page can be sent to Bing through their
   connected Bing Webmaster Tools key, and a Search Console URL Inspection link
   opens where they press Request indexing.

## Daily rechecks and alerts

The cron (`recheckDuePostStacks` in `worker/lib/scheduled.js`) rechecks up to 80
posted URLs per run: each post 2 days after it was posted, then once a day.
A post that was live and is now removed, noindexed or missing its link sends one
`post_stack.post_lost` event per site to the owner's webhooks and Slack, Teams
or Discord. A post that was live and now sits behind a login wall (LinkedIn,
Facebook) keeps its last known status.

## One-click publishing

Only channels whose APIs let an app post for a person, from the customer's own
account (`worker/lib/post-publish.js`, table `post_publish_accounts`, migration
0145, secrets sealed with `FIX_APPLY_ENCRYPTION_KEY`):

| Channel | How the customer connects | Result |
| --- | --- | --- |
| GitHub Gist | Pastes a classic token with only the `gist` scope (tokens with any other scope but `read:user`/`user:email` are refused) | Public gist, file `<keyword>.md` |
| Google Docs | "Allow Google Docs" adds `drive.file` to their existing Google connection (we only see files we create) | Doc shared with anyone with the link and published to the web (`/pub` URL) |
| LinkedIn | Signs in with LinkedIn (`openid profile w_member_social`); needs `LINKEDIN_CLIENT_ID`/`LINKEDIN_CLIENT_SECRET` | Public post via the Posts API (`LinkedIn-Version`, default 202607) |

Facebook Pages and Instagram need Meta app review, Reddit's API needs approval
for commercial use, YouTube has no API for community posts, Medium stopped
issuing tokens and X's API is paid monthly, so those stay Copy text + Open.
Publishing never happens on its own: the customer presses Publish, and the MCP
tool `publish_post` requires `confirm: true` after the owner approved the draft.

## Guard rails (why it is not a parasite-SEO spam cannon)

- Google's spam policies (scaled content abuse, site reputation abuse) target
  mass-produced posts made to game rankings. So: one stack per keyword per 30
  days, 5 stacks a week per site, and only channels the customer owns.
- Nothing is auto-posted; each post is written to stand on its own.
- Posts are never sent to third-party "indexers" (Primeindexer and similar).
  Google's Indexing API is only for job postings and livestreams and is spam
  checked; the third-party services' results are self-reported. We only nudge
  the customer's own page through Search Console and Bing.

## Where it shows

- Report Insights panel "Share each keyword's page on your own channels"
  (`src/pages/report/PostStackPanel.jsx`); teaser shows how many tracked
  keywords aren't in the top 3.
- `GET|POST /api/reports/{id}/post-stacks`, `PUT /api/reports/{id}/post-stacks/{stackId}`,
  `POST /api/reports/{id}/post-stacks/check`, `POST /api/reports/{id}/post-stacks/{stackId}/index`
- Same under `/v1/audits/{audit_id}/post-stacks` with an API key (GET returns
  counts only without a paid plan).
- MCP tools `list_post_stacks`, `create_post_stack`, `record_post`, `check_posts`, `publish_post`.
- `POST /api/reports/{id}/post-stacks/{stackId}/publish` and `/v1/audits/{audit_id}/post-stacks/{stack_id}/publish`; accounts at `GET /api/post-publish`, `PUT|DELETE /api/post-publish/github_gist`, `POST /api/post-publish/linkedin/connect`.
- Tables `post_stacks`, `post_stack_posts` (migration 0144), deleted with the account.
