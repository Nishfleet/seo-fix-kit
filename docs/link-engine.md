# Link engine: one ranked list of sites to ask for a link

Link building is mostly a data join. For the site of a finished audit, the link
engine joins every link signal the account has and ranks the sites worth asking:

| Signal | Source | Stored in |
| --- | --- | --- |
| Links to your competitors, not to you | Common Crawl web graph ([link-graph.md](link-graph.md)) | the report's `linkProfile.linkGap` |
| Ranks in Google for your tracked keywords | Each results page rank tracking reads ([rank-tracking.md](rank-tracking.md)) | `serp_snapshots` |
| Cited by Google AI Overviews for your keywords | Same results pages (DataForSEO) | `serp_snapshots.ai_sources_json` |
| Cited by ChatGPT, Claude, Perplexity, Gemini for your buyers' questions | AI visibility tracker samples, last 45 days | `ai_visibility_samples` |
| Already links to you | Link graph refs, page backlinks, imported or Bing backlinks, server log referrers | report and `log_signals` |
| Already asked | Outreach the customer records | `outreach_prospects` |

Score (0 to 100): competitor links 30, AI engines citing it 25, your keywords it
ranks for 20 (each capped at three), authority 25. Sites that already link,
search engines, social networks, user-generated platforms and marketplaces are
left out; sites with outreach recorded move to the outreach list. Each row says
why it is there and, when you rank for one of its keywords, which of your pages
to pitch.

Server logs uploaded on a report add three things, kept as counts only (the log
itself is never stored): sites sending visits (live links, left out of the
list), visits from AI answers (ChatGPT, Perplexity, Claude, Gemini, Copilot) and
the pages AI crawlers read most, which are where new links help AI answers most.

Rank tracking keeps every results page it reads, so `serpHistory` shows each
keyword's position over the last 180 days (first versus latest; not in the top
10 counts as 11).

## Where it shows

- `GET /api/reports/{id}/link-opportunities`, `PUT /api/reports/{id}/outreach` (signed in, full report access)
- `GET /v1/audits/{id}/link-opportunities`, `PUT /v1/audits/{id}/outreach` (API key; without a paid plan the GET returns counts only)
- MCP tools `link_opportunities` and `record_outreach`
- `GET /api/reports/{id}/data-assets`, `GET /v1/audits/{id}/data-assets` and MCP tool `get_data_asset_ideas`: linkable data asset ideas from the site's own data (earned links only)

Nothing here makes new paid calls: it reuses data the plan's existing caps
already paid for.

## Outreach tools (link depth)

All in the report's "Who to ask for a link next" panel, paid plans only, under `/api/reports/:id/link-outreach/*`
(`worker/lib/link-outreach.js`, rules in `shared/link-outreach.js`). Third-party pages are fetched as SEOFixKitBot,
robots.txt obeyed, private addresses refused.

- **Unlinked mentions** (`GET mentions`): stories naming the brand in the last three months from the GDELT news
  index and Hacker News (both free, no key), fetched and checked for a link to the site. Cached a day per site.
- **Journalist requests** (`GET journalist-requests`): #journorequest and #PRrequest posts on mastodon.social and
  journa.host, matched to the site's keywords and headings. X and Bluesky search need paid or signed-in APIs, so
  they are not read. Cached an hour, shared by all customers.
- **Contact finder** (`GET contacts?domain=`): public emails, contact and write-for-us pages and social profiles
  from the prospect's home page and up to three contact pages. Cached 30 days.
- **Did the promised link go live** (`POST check-links`): each prospect with a "page where they'll add your link"
  is fetched; the result (live, nofollow, noindexed page, not there yet, page gone) is saved on the outreach row
  (migration 0142) and a live link moves "Replied" to "Won".
- **Won-link watch** (`worker/lib/won-link-watch.js`, monitoring cron lane): on Pro and Agency Workspace, every
  site with won or replied links is re-checked once a week (up to 8 sites per run). A link that was live and is now
  removed, nofollow, on a noindexed page or on a gone page sends an audit email, a push alert and the `link.lost`
  webhook (a chat default), naming the page, the reason and the outreach contact. A page that doesn't load is not
  counted as lost.
  Each run takes the 30 stalest links not checked in the last week, so a site with more catches up on the
  next run instead of refetching the same pages.
- **Lost-link alerts for the whole profile** (`worker/lib/profile-lost-links.js`, after each scheduled audit): new
  entries in the profile's lost and now-nofollow links with authority at or above the profile's median send
  `link.lost` with `source: "profile"`, a push alert and an email. Up to 10 a week per site, strongest first; links
  held back by the cap go out first the next week (`alerted = 0`). The site's first check only records what's
  already lost (`alerted = -1`, plus an empty-`source_url` marker row so a site with nothing lost still counts as
  checked and its first real loss alerts). Owners can turn the email off with "Lost links" under Email updates
  (`email_preferences.lost_link_emails`, migration `lost_link_alerts`).
- **New-link alerts** (`alertProfileNewLinks`, same scheduled run): profile links marked `isNew` with authority (or
  vendor rank) at or above the profile's median send `link.gained` (with `scope`), a chat message and an email listing
  domain, page, anchor and target. New links count once per linking domain (its strongest new page, with `pages` for
  how many new pages link from it), so one site linking from many pages can't fill the cap. A site alerts again when it links from a page not seen before and its last alert is over 30 days
  old (a second guest post); a link that had a `link.lost` alert and is live again on the same page is sent at once as
  `link.gained` with `regained: true` (shown as "won back"), and its lost row is cleared so a second loss alerts again.
  When the crawl's spelling of that page is still marked removed (the page came back under another spelling, or the
  site was won back from a new page), the row is kept as settled instead (`alerted = 2` when the same page came back
  under another spelling, `3` when the site was won back from a new page), so no weekly lost alert repeats. It is
  cleared once the page is no longer marked removed in the crawl file (every removed page counts, not only the 20 the
  report lists), and a `2` row is also cleared, so the loss is alerted again, once the returned copy is no longer live.
  A new page from a site whose lost link is not back counts as won back too, at once, but only when that site has no
  other live link. Both checks read every link in the site's current crawl file with its live-check status, plus
  discovered and news links (`standingSourcesFor`, read at alert time, never stored in the report), plus the report's
  shown links (which include DataForSEO's), so a small site's link is found when it returns and a site still linking
  from another page or a news mention is not called won back. A page the live check found removed or gone never counts
  as the site's other link, and DataForSEO's or Bing Webmaster's copy of it (their indexes lag, and DataForSEO's answer is cached for 7
  days) is left out of the report's live links. Pages are matched however each source spells them: http or https,
  with or without www or a trailing slash, in any letter case, and the lost, restored and seen-page bookkeeping
  matches the same way. A restored page is never also announced as a new link, in the same alert or later. Up to 20 domains a week
  per site, with the same first-check baseline and held-back rows (`new_link_alerts`, migration 0227; rows written
  since this change hold the domain in `source_url`). "New links" under Email updates turns the email off
  (`email_preferences.new_link_emails`); "Every new link" (`new_link_scope = 'all'`) drops the authority floor for
  every channel whether or not the email is on, which helps spot spam bursts. Both are set over the API at
  `GET`/`PATCH /v1/link-alerts` (camelCase or snake_case names) and in MCP with `get_link_alerts` and
  `set_link_alerts`. Link emails need audit emails on too, so the response has `auditEmails`, `newLinkEmailsActive`,
  `lostLinkEmailsActive` and a `note` when link emails are on but paused.
- **Broken link building** (`report: "broken"` on the backlink report, Research panel "A rival's dead pages that
  still get links", `/v1/audits/:id/backlink-depth` and MCP `backlink_report`): one DataForSEO backlinks call per rival
  filtered to `is_broken`, one row per linking domain, cached 7 days. Up to 25 dead pages are re-checked with the polite
  fetcher (a page that loads again is dropped) and up to 10 get their old title from the Wayback Machine. The linking
  sites for the last 5 rivals checked are saved per owner and site (`worker/lib/broken-backlinks.js`) and join the link
  opportunities with the reason "Links to a dead page on rival.com", plus the own page whose title matches best as the
  pitch URL for the draft.
- **Outreach drafts** (`POST draft`): a short email per prospect from Claude, $0.03 from the plan allowance.
- **Why a link was lost**: the live link checker (`server/crawl-links.js`) and the imported-backlink audit now
  say whether the linking page was deleted, redirects elsewhere, was noindexed, dropped the link, or made it
  nofollow.
- **Disavow**: spammy-looking links are a notice that says Google ignores them; disavow is advised only with a
  manual action for unnatural links in Search Console, or links the owner knows were bought.

## Sending outreach from your own mailbox

Paid accounts connect Gmail or Outlook once (OAuth, the refresh token sealed
with `GOOGLE_TOKEN_KEY`, table `mail_connections`, migration 0147). Then
"Write email" on any link opportunity opens a composer
(`OutreachComposer.jsx`): the contact emails found on the prospect's site
(the existing contacts lookup), a template (three built in, picked from why
the site is on the list, plus saved ones in `outreach_templates`) or an AI
draft, and up to two follow-ups 3 to 14 days apart.

- Sending (`worker/lib/outreach-mail.js`): Gmail `users.messages.send` with a
  plain-text MIME message; Outlook Graph `POST /me/messages` then `/send`.
  Header values are stripped of line breaks, so nothing can add a Bcc.
  At most 40 outreach emails per account per 24 hours, and one first email
  per prospect.
- Every 15 minutes (`runOutreachMail` in the scheduled tasks) it checks each
  open thread for a message from anyone else. A reply marks the prospect
  Replied and cancels its follow-ups. Due follow-ups then go out in the same
  thread, only while the prospect is still Contacted, so pressing Replied,
  Won or Not a fit also stops them.
- Follow-ups are real replies. Gmail follow-ups keep the `threadId` and send
  `In-Reply-To` and `References` with the first email's Message-ID (ours, or
  the one Gmail stored when the mailbox can read metadata). Outlook follow-ups
  go through `createReply` on the first email, using immutable ids so the id
  survives the move to Sent Items, and stay in its conversation. Before each
  follow-up, every thread the prospect was emailed in is checked for a reply
  (`rfc_message_id`, migration 0225).
- Before the first email, a DNS-over-HTTPS lookup (Cloudflare, free) checks the
  address's domain: no such domain, a null MX, or no MX and no A record blocks
  the send, as does a throwaway mail domain. A failed lookup never blocks.
- A message from mailer-daemon, postmaster or a mail delivery system in the
  thread counts as a bounce, not a reply. The first email shows as bounced,
  its follow-ups are cancelled, and the address goes on a per-account
  suppression list (`outreach_bounces`, migration 0210) so it is never sent to
  again. The prospect's contact is cleared, so another address at the same
  site can be tried.
- Do-not-contact list (`outreach_do_not_contact`, migration 0220): one list per
  account of email addresses and registrable domains. `sendOutreach` refuses
  any address on it, any address at a listed domain, and a listed prospect
  domain (409, code `DO_NOT_CONTACT`); due follow-ups to them are cancelled.
  Adding an entry cancels scheduled follow-ups to it on every site. A reply whose
  subject (when it isn't our own) or preview text asks to be removed
  (`optOutReply` in `shared/do-not-contact.js`) adds the sent-to and replying
  addresses as `opted_out`, marks the prospect Lost and stops its follow-ups.
  Gmail returns only headers under `gmail.metadata`, so there it reads the
  subject. Public mail domains (gmail.com and so on) can only be listed by
  full address. Link opportunities leave listed domains out
  (`summary.doNotContact`) and tag rows another site of the account emailed in
  the last 30 days (`contactedFor`); the composer warns about that and blocks
  listed addresses before sending. Routes: `GET/POST /api/outreach/do-not-contact`,
  `GET /api/outreach/do-not-contact/check`, `DELETE /api/outreach/do-not-contact/:entry`,
  the same under `/v1/outreach/do-not-contact`, MCP `do_not_contact` and the
  Zapier action `add_to_do_not_contact`.
- Routes: `GET/DELETE /api/outreach/mailbox`, `POST /api/outreach/mailbox/connect`,
  `GET /api/outreach/mailbox/callback`, `POST /api/outreach/templates`,
  `DELETE /api/outreach/templates/:id`, `POST /api/reports/:id/outreach/send`,
  `GET /api/reports/:id/outreach/messages`.

Owner setup (off until done):

1. Google Cloud: add `https://seofixkit.com/api/outreach/mailbox/callback` as
   a redirect URI on the existing OAuth client, and add the `gmail.send`
   scope to the consent screen (a sensitive scope: Google reviews it, no
   security audit). Reply detection in Gmail needs `gmail.metadata`, a
   restricted scope that requires Google's yearly CASA security assessment;
   set `MAIL_GMAIL_READ=true` only once that passes. Until then Gmail users
   press Replied themselves, and the composer says so.
2. Microsoft Entra: on the app used for Microsoft Advertising (or a new one
   in `MAIL_MICROSOFT_CLIENT_ID` and `MAIL_MICROSOFT_CLIENT_SECRET`), add the
   same redirect URI and the delegated Graph permissions `Mail.Send`,
   `Mail.ReadWrite` and `User.Read`. No admin consent is needed.
