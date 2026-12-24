# Launch plan: Monday 14 December 2026

Times are India (IST). Product Hunt's day runs 00:01 to 23:59 Pacific, which
is **13:31 Monday to 13:29 Tuesday IST**. Ranking is decided in the first
hours, so the useful work happens on Monday afternoon and evening IST.

## Before launch day

| When | What | Who |
| --- | --- | --- |
| Now | Submit Google OAuth verification (consent screen, scopes, demo video). Takes up to 10 days. | Owner |
| Now | Set production keys (GitHub App, Google, CMS apps, AI providers) from `/mnt/project-files/go-live/go-live-prompt.md` | Owner |
| Now | Dodo: keep the live prices (Fix Pack $99 one-time, Pro $99/mo, Agency Workspace $249/mo). Buy one Fix Pack with a real card, then refund it. | Owner |
| Now | Shopify: `shopify app deploy`, set the IP allowlist (AS13335, United States and Canada; see docs/shopify-app-store.md), then submit for review. MCP registries: submit `server.json`. | Owner |
| Fri 11 Dec | Create the Product Hunt draft (copy below), schedule it for 14 Dec, line up a hunter or self-hunt | Owner |
| Fri 11 Dec | Record the 60 to 90 second demo (shot list below); use it for Product Hunt, the homepage and Google verification | Owner |
| Sat 12 Dec | Write personal messages to 30 to 50 people who'd genuinely use it (not "please upvote") | Owner |
| Sun 13 Dec | Set `SEOFIXKIT_LAUNCH_EMAIL=true` so the waitlist email goes out from 19:30 IST on launch day | Owner |
| Sun 13 Dec | Check `/api/health`, run a free check, sign in, open a report, start a checkout | Owner |

## Launch day, Monday 14 December (IST)

| Time | What |
| --- | --- |
| 13:31 | Product Hunt goes live. Post the maker comment straight away. |
| 13:45 | First wave: personal messages to the people you lined up, linking the Product Hunt page |
| 14:00 | X and LinkedIn launch posts (copy below) |
| 17:00 | Indie Hackers launch post |
| 19:30 | Waitlist "we're live" email starts sending, in batches of 40 every 15 minutes |
| 20:30 | Show HN post (US morning), titled as below. Reply to every comment within the hour. |
| 21:00 | Second wave of messages: people in US time zones |
| 22:00 to 02:00 | Reply to every Product Hunt and HN comment. Turn good questions into FAQ entries. |
| Tue 13:29 | Product Hunt day ends |

Reddit (r/SEO, r/bigseo, r/SaaS, r/SideProject): post on Tuesday, one
subreddit a day. Lead with a real finding from your own checks, for example
how many of the 19 prospect sites in `docs/market.md` hide their main content
from AI crawlers. Link to the tool only where the subreddit's rules allow it.

The daily digest email shows sign-ins, buyers and revenue by channel
(`ref` and `utm_source` tags), so tag every link you post:
`?ref=producthunt`, `?ref=hn`, `?utm_source=x`, `?utm_source=linkedin`,
`?utm_source=indiehackers`, `?utm_source=reddit`.

## Copy

**Product Hunt tagline (60 characters max):**
SEO audits that prove each fix worked, for Google and AI

**Product Hunt description:**
SEO Fix Kit opens your pages in a real browser, the way Google and AI
crawlers see them. It lists only the problems that are really there, each
with evidence and the fix, and then reruns the check to prove the fix worked.
Fixes can go out as a GitHub pull request or straight to WordPress, Shopify or
Webflow after you approve them.

**Maker comment:**
Hi Product Hunt. I built SEO Fix Kit because every audit tool I tried gave me
a long list of "issues" that weren't real, and no way to know whether my fix
had worked. SEO Fix Kit renders every page in a real browser, rules out false
alarms, writes the fix, and reruns the check so you can see the score move.
It also checks whether ChatGPT, Claude, Perplexity and Gemini can read and cite
your pages. The one-page check is free with no account. The Fix Pack is $99,
one payment with no subscription, and Pro is $99 a month. I'm here all day
and I read every comment.

**Show HN title:**
Show HN: SEO audits in a real browser that rerun to prove each fix worked

**X / LinkedIn:**
Launching SEO Fix Kit today. It checks your site the way Google and AI
crawlers really see it, lists only real problems with the fix for each, and
reruns to prove the fix worked. Free check, no account: seofixkit.com/check

## Demo video shot list (60 to 90 seconds)

1. Paste a real URL into `/check`; the score and problem count appear (10s).
2. Open a full report: one problem, its evidence, and the fix (15s).
3. Ship the fix: a GitHub pull request or a one-click CMS fix (15s).
4. Rerun: the score goes up and the problem is marked fixed (10s).
5. AI visibility: which engines cite the site (10s).
6. For Google verification only, add: the consent screen, then Search Console
   clicks and queries shown in the report (20s).

## Founder outreach

Send each prospect a link that opens the free check with their own page
already filled in, tagged so a sign-in and a sale are credited to outreach. The
link does not start the check by itself (only links from our own pages do):
the visitor presses "Check this page", so say
"one click" rather than "opens the result":

`https://seofixkit.com/check?url=https://their-site.com/&utm_source=outreach&utm_campaign=<their-domain>`

Lead with one problem the check finds on their page, in your own words.
Never claim a result the check didn't show.

## After launch

- Week 1: reply to every support email the same day; write up what people
  asked as help pages.
- Week 2: submit the directories and listicle pitches in `docs/market.md`.
- Day 30 (13 Jan 2027): raise the Fix Pack price in Dodo to $299.
- Publish a launch teardown on the blog with real numbers.
