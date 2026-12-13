# Launch posts

Drafts for Product Hunt, Show HN, Indie Hackers, LinkedIn and X. Times follow
`docs/launch-plan.md` (Monday 14 December 2026, IST). Nothing here has been posted.

## Before you post

- [ ] Product Hunt: create the draft and schedule it from your own account; you are the maker. Free.
- [ ] Show HN, Indie Hackers, LinkedIn, X: post from your own accounts. Free.
- [ ] Check `https://seofixkit.com/pricing` shows Fix Pack $99 with the early-bird line ("Early bird: save 67% Regular price $299. Offer ends 12 Jan 2027."), Pro $49.99 a month with a 7-day trial, and Agency Workspace $149.99 a month. The early bird runs from 14 December 2026 to 12 January 2027; anything you post after that quotes $299 or no price.
- [ ] Check `/pricing` shows the row "Fixes opened as a GitHub pull request". It appears only when the GitHub App is configured (`worker/lib/plan-pricing.js`). If it is missing, cut the pull request mentions below.
- [ ] Run a free check on a client-rendered site yourself so the numbers you quote in comments are real.
- [ ] Tag every link as below so the daily digest credits each channel.
- [ ] Ask for feedback, not upvotes, everywhere.

Tagged links:

- Product Hunt: `https://seofixkit.com/?ref=producthunt`
- Show HN: `https://seofixkit.com/check?ref=hn`
- Indie Hackers: `https://seofixkit.com/check?utm_source=indiehackers`
- LinkedIn: `https://seofixkit.com/check?utm_source=linkedin`
- X: `https://seofixkit.com/check?utm_source=x`

---

## Product Hunt

**Name**: SEO Fix Kit

**Tagline** (60 characters max):
Check how Google and AI see your site, fix it, prove it

(55 characters.)

**Description** (260 characters max):
Can Google and AI answers read your site? SEO Fix Kit loads your pages like their crawlers do, writes the fix into your code or CMS, and reruns to prove it worked. Check any page free, no sign-up.

(About 200 characters. Recount in the form.)

**Topics**: SEO, Developer Tools, Artificial Intelligence, Marketing, No-Code.

**Links**: website `https://seofixkit.com/?ref=producthunt`.

**First maker comment**:

> Hi Product Hunt, I'm Nishant and I built SEO Fix Kit.
>
> A lot of sites today are built with Lovable, Bolt, Replit, v0 or a React framework. In a browser they look complete. In the raw HTML that a plain crawler fetches, the page is often an empty shell, and the text only appears after JavaScript runs. Google renders JavaScript, but most AI crawlers read only the raw HTML.
>
> SEO Fix Kit loads each page in a real browser and compares it with the raw HTML, so you can see the gap in words and links. It lists only problems it can prove, with the evidence. Then it writes the fix: as files, a GitHub pull request, or a change in WordPress, Shopify or Webflow that you approve first. After that it reruns the check so you can see what is fixed. Your fixes stay if you cancel.
>
> Check any page free, no sign-up. Create a free account to audit up to 1,000 pages of a site you verify. Pay when you want every fix and a rerun that proves it worked: the Fix Pack is one payment per report, at a $99 early-bird price until 12 January ($299 after), and Pro is $49.99 a month with a 7-day free trial.
>
> No ranking or traffic promises. I'll be here all day and I'd value blunt feedback, especially if the check gets something wrong on your site.

**Thumbnail**: `store-assets/directories/logo-512.png` (export another size from `store-assets/directories/logo.svg` if the form asks for one).

**Gallery** (Product Hunt recommends 1270 x 760; check the form). Owner step: website screenshots are being captured into `store-assets/screenshots/`; pick or resize the matching ones from there, and take the CMS and pull request ones yourself:

1. The free check on a client-rendered page, with the "Words (raw HTML → browser)" panel showing the gap.
   Caption: "What crawlers that skip JavaScript see, next to what your visitors see."
2. One problem in a full report, with its evidence and the fix.
   Caption: "Only problems we can prove, each with the evidence and the fix."
3. A fix preview in WordPress, Shopify or Webflow, showing the old and new value.
   Caption: "Approve a fix and it is written into your CMS. Undo is one click."
4. A GitHub pull request opened by SEO Fix Kit (only if the GitHub App is live).
   Caption: "Or ship the fix as a pull request you review and merge."
5. The rerun, with problems marked fixed.
   Caption: "Rerun the check to see what is fixed."

Use the 60 to 90 second demo from `docs/launch-plan.md` as the video.

---

## Show HN

**Title** (80 characters max):
Show HN: SEO Fix Kit, see your site as AI crawlers do and rerun to prove fixes

(78 characters.)

**URL**: `https://seofixkit.com/check?ref=hn`

**First comment**:

> I built this after running audit tools on JavaScript sites and getting long lists of "missing H1" and "thin content" findings that were not true in a browser, and no way to tell whether a fix had worked.
>
> How it works: each audited page is fetched as raw HTML and also rendered in headless Chromium (Cloudflare Browser Rendering). The two are compared, so a heading or link that only exists after JavaScript runs is marked as fine for Google but flagged for crawlers that skip JavaScript. That gap is the main thing it shows on client-rendered SPAs, including sites built with Lovable, Bolt, Replit and v0. It also reads robots.txt and checks the CDN for AI crawler access, splitting answer and citation bots (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, PerplexityBot) from training-only ones (GPTBot, ClaudeBot, Google-Extended).
>
> Fixes go out as files, a GitHub pull request, or a write to WordPress, Shopify or Webflow that previews first, keeps the old value and can be undone. Then it reruns the check on those pages. There is also an MCP server at `/mcp` with OAuth, so you can run it from Claude, ChatGPT or Cursor.
>
> Stack: Cloudflare Workers, D1, R2 and Queues.
>
> What it is not, and what isn't done:
>
> - It does not promise rankings, traffic or AI citations. Readiness is the floor, not a predictor.
> - The readiness check does not sample AI engines or monitor citations.
> - Standard audits go up to 1,000 pages. Bigger crawls on paid plans run in batches and are slower.
> - It has no backlink or keyword database of its own; those reports use a data provider.
> - The Shopify app, WordPress.org plugin and Chrome extension are not in their stores yet. The WordPress plugin installs from a zip on the site today.
> - It is a one-person company. No SOC 2 yet.
>
> The single-page check is free with no account. I'd like to hear where it gets your site wrong.

(Before posting, confirm the store status line is still true; edit it on the day.)

---

## Indie Hackers

**Title**: I launched SEO Fix Kit today: a site check for JavaScript and AI-built sites that reruns to prove fixes

**Post**:

> Today I'm launching SEO Fix Kit.
>
> The problem I kept hitting: audit tools read the raw HTML, so on React and AI-built sites (Lovable, Bolt, Replit, v0) they report missing headings and thin pages that look fine in a browser. And when you do fix something real, nothing tells you whether it worked.
>
> What SEO Fix Kit does:
>
> - Loads every page in a real browser and compares it with the raw HTML, which is roughly what Google sees next to what most AI crawlers see.
> - Lists only problems it can prove, with evidence.
> - Writes the fix into your code or CMS (files, a GitHub pull request, or WordPress, Shopify and Webflow after you approve).
> - Reruns the check to show it worked. Your fixes stay if you cancel.
>
> Pricing: check any page free, no sign-up. Create a free account to audit up to 1,000 pages of a site you verify. Fix Pack is one payment per report, at a $99 early-bird price until 12 January ($299 after). Pro is $49.99 a month with a 7-day free trial. Agency Workspace is $149.99 a month.
>
> What I'd like from this community: run the free check on your own site and tell me where it is wrong or unclear. I'll post real numbers from the launch here in a few weeks.
>
> Nishant
>
> https://seofixkit.com/check?utm_source=indiehackers

---

## LinkedIn

> Today I'm launching SEO Fix Kit.
>
> Many sites now look complete in a browser but send crawlers an almost empty page, because the text only appears after JavaScript runs. Google renders it. Most AI crawlers don't.
>
> SEO Fix Kit checks your site the way Google and AI crawlers see it, writes the fix into your code or CMS, and reruns to prove it worked. Your fixes stay if you cancel.
>
> Check any page free, no sign-up: https://seofixkit.com/check?utm_source=linkedin
>
> If you build with Lovable, Bolt, Replit or v0, I'd especially like to see what it finds on your site.

---

## X

**Post 1** (280 characters max):

> Can Google and AI answers read your site?
>
> Launching SEO Fix Kit: it checks your pages the way their crawlers do, writes the fix into your code or CMS, and reruns to prove it worked.
>
> Free check, no sign-up: https://seofixkit.com/check?utm_source=x

**Reply under it**:

> Built for JavaScript-heavy and AI-built sites (Lovable, Bolt, Replit, v0). The check shows the word count in the raw HTML next to the rendered page, so you can see what crawlers that skip JavaScript miss.
