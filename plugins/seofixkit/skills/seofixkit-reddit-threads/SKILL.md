---
name: seofixkit-reddit-threads
description: >-
  Find open Reddit threads that already rank on Google's first page or get cited
  by AI answers for buyer searches, and draft replies moderators leave up, through
  SEO Fix Kit's hosted MCP (https://seofixkit.com/mcp). Writes a ranked queue with
  each thread's rules and a ready-to-post reply; never posts. Use for Reddit SEO,
  "best X reddit" results, getting mentioned on Reddit or which threads ChatGPT
  cites.
license: MIT
metadata:
  author: SEO Fix Kit
  mcp: https://seofixkit.com/mcp
  version: 1.0.0
---

# Reddit threads that rank

A thread already on page one, or already quoted by ChatGPT, has the traffic a new post would take months to earn. A helpful comment there is seen from day one. So the work is finding the right threads and writing replies worth keeping, not posting more.

## Setup (about 30 seconds)

1. Add the MCP server. Your client opens a browser to sign in the first time.

   - Claude Code: `claude mcp add --transport http seofixkit https://seofixkit.com/mcp`, then run `/mcp` and choose Authenticate.
   - Cursor (`.cursor/mcp.json`): `{ "mcpServers": { "seofixkit": { "url": "https://seofixkit.com/mcp" } } }`
   - Codex: `codex mcp add seofixkit --url https://seofixkit.com/mcp`
   - Clients without sign-in: send `Authorization: Bearer sfk_live_...` with a key from Developer API in your account.

2. Call `list_sites` and use a verified site, then `list_audits` for its latest audit. If a tool returns `connect_url` or `upgrade_url`, give it to the user and stop until they're back.

SEO Fix Kit pays for the Google data on its side. Never ask the user for an API key or login for a keyword or search data provider.

## Tools

| Tool | Use |
| --- | --- |
| `serp_results` | Google's top 10 for a term, with each result's URL and the domains an AI Overview cites. Run it for the keyword and for "keyword reddit" |
| `serp_insights` | Saved results for tracked keywords at no cost, including competitors found in them |
| `get_ai_cited_sources` | Pages AI answers cite for a tracked site's questions. Keep the reddit.com rows |
| `ai_visibility_explore` | Ask one buyer question of the AI engines that are on and see which pages each answer cites. Shows the cost first |
| `keyword_metrics` | Volume and CPC, to put the most valuable searches first |

## What you need from the user

- The product: name, what it does in one line, who it's for, and its honest weak spots.
- 10-30 buyer searches: "best X", "X vs Y", "X alternative", "X for [who]".
- 3-6 competitors buyers compare it with.

## Workflow

1. **Find threads.**
   - If the site is tracked for AI answers, take the reddit.com rows from `get_ai_cited_sources` first: AI answers already quote them.
   - Run `serp_results` for each search and for the same search with "reddit" added. Keep reddit.com results in the top 10, and Reddit domains in the AI Overview citations. Tell the user how many new searches that is before you run them; repeats within 6 days are free.
   - For a few top questions, `ai_visibility_explore` shows which Reddit threads the engines cite (show its cost first).
   - Merge by thread id (the part after `/comments/`). Note for each: URL, subreddit, title, the search it ranks for, Google position or the engine citing it.
2. **Check each thread** by reading its public JSON (the thread URL plus `.json`, with a descriptive User-Agent). Drop it if any of these fail:
   - Seen: top 10 on Google for a target search, or cited by an AI answer.
   - Open: not archived and not locked. Reddit archives most threads after about 6 months.
   - Rules: read the subreddit's rules. Drop it if product mentions are banned. If self-promotion is banned but recommendations are fine, keep it and disclose.
   - Asking: the original post asks for a recommendation, a comparison or help with a problem the product solves. Drop rants, news and memes.
3. **Score what's left**: visibility (AI cited or Google 1-3: 3, Google 4-10: 2), plus last comment age (under 30 days: 2, under 180 days: 1), plus fit (solves the exact problem: 3, partly: 1). Drop anything under 4: a weak fit on a busy thread reads as spam to everyone who lands there.
4. **Draft one reply per thread**, following the reply rules below.
5. **Write `seo/reddit-queue.md`**: date, product, how many threads qualified out of how many found, then one section per thread, best score first, with URL, where it ranks or is cited, open status and last comment age, rule notes, the detail from the post to mention, and the reply in a text block. End with a table of dropped threads and the check each failed, so the next run skips them.
6. Sum up in chat: found, qualified, dropped by which check, and the top 3.

## Reply rules

- Answer the question in the first sentence, before naming any product.
- Mention something specific from the post: their stack, team size, budget or the error they quoted.
- No links of any kind. Write the product name; people who want it will search for it.
- Name 1-2 real alternatives and when each is the better pick. A reply that only praises one product reads as an ad.
- If the product is the user's own, say so in a short clause, like "(I work on Acme, so I'm biased)". Reddit and most subreddits require it.
- 4-8 sentences, plain and specific. No hype words, feature lists or exclamation marks.
- End with one tip that helps whichever tool they choose.
- Check each draft against these rules and the thread's subreddit rules before it goes in the queue.

## Tell the user before they post

- Post from an account with real history in that subreddit; brand-new accounts get filtered.
- At most 2 replies a day, never 2 in one subreddit on the same day.
- Never ask anyone to upvote.
- Re-check the queue after 30 days: threads get archived or locked, and new ones climb.
- To see whether it worked, re-run `get_ai_cited_sources` or the same `ai_visibility_explore` questions 2-4 weeks later.

## Rules

- Never post, vote, message or create accounts for the user. Drafts only.
- Never queue an archived or locked thread, or one in a subreddit that bans product mentions.
- Reply to threads that already rank instead of starting new promotional ones.
- Needs a paid plan. AI answer tools need Pro or Agency Workspace.

Workflow ideas adapted from the MIT-licensed reddit-serp skill in Illyism/seo-skills.
