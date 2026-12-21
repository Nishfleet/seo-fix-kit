# AI visibility tracker

Weekly check of how answer engines answer your buyers' questions: whether they name the site, cite it, and which competitors and sources they name instead. Pro (`proof_monitoring`, 3 sites) and Agency Workspace (`agency_workspace`, 25 sites) only; founder sessions bypass the gate.

## How it works

- **Questions** (`shared/ai-visibility.js` `buildBuyerPrompts`): up to 20 per site, from the latest audit's keyword rows (imported CSV or Search Console once #458 is merged), page titles and H1s, the competitor benchmark, plus one branded question. Owners can edit them (max 25) and the competitor list (max 5). Each question is tagged branded or non-branded (brand name, alias or domain) and by intent (informational, commercial, transactional) in `shared/ai-prompt-tags.js`; owners correct tags in the Question types editor and overrides are saved on the prompt. `summary.segments` holds mention and citation rates per branding and intent, the page has a Branded or not switch and an intent filter, and the client report leads with non-branded questions because they show discovery by buyers who don't know the brand yet. The BigQuery `ai_visibility` table carries `branded`, `intent`, `sentiment`, `negative_aspects` and `positive_aspects` per answer (existing tables are patched with the new nullable columns).
- **Engines** (`worker/lib/ai-answer-engines.js`): ChatGPT (OpenAI Responses API + `web_search`), Claude (Messages API + `web_search`), Perplexity (Agent API + `web_search`), Gemini (Google Search grounding). All have live web search on, so answers and sources match what buyers see.
- **Runs** (`worker/lib/ai-visibility.js`): the 15-minute cron starts due runs, freezes the questions, brand, competitors and engines in `plan_json`, samples 64 answers per tick (claimed with a compare-and-set on the cursor so overlapping ticks never ask twice), then writes one summary per run: mention rate, citation rate, share of voice, average rank, per-engine and per-question grids, top cited sources and recommendations. Samples are kept 180 days; summaries stay for the trend.

## Deeper reads (build 6)

`shared/ai-visibility-depth.js` (pure) and `worker/lib/ai-visibility-alerts.js`:

- **Tone, objections, wrong facts.** Every answer that names the brand is read once by the cheapest configured model without web search (OpenAI, then Gemini, Anthropic, xAI; about $0.002 a read, `JUDGE_UNIT_COST_USD`), which returns its tone, the objections it raises and the claims that contradict the site's facts. The facts are what the owner writes on the site (Edit, "Facts answers should get right") plus the title, H1 and description of the home, about, pricing, product and FAQ pages from the latest audit, refreshed when the site's settings are saved. With no judge key a word-list read covers tone and objections; wrong facts need the judge.
- **Model versions.** Each sample stores the model the engine says answered (`model` in the response, `modelVersion` for Gemini). Each run's summary lists them, and the trend marks the run where an engine's model changed.
- **Personas and places.** Up to 3 buyer types and 3 places. They rotate across the questions ("I'm a deck builder based in Austin. ..."), so they never add answers or cost; the summary shows the mention rate for each.
- **Inclusion from repeat asks.** Owners can ask each question up to 2 times per check (Pro) or 3 (Agency). The base pass (each question once per engine) always runs; repeats fill up to the plan's answer cap per run (`RUN_ANSWER_CAP`: Pro 120, Agency 180) and skip Brave, whose ranking does not vary. The summary reports how many question-engine pairs named the brand every time, some of the time or never.
- **Platforms.** Citations on Reddit, YouTube, LinkedIn, Quora, X, Facebook, Medium, Wikipedia, G2, Capterra, Trustpilot, GitHub and TikTok are counted per platform with the exact threads and videos.
- **Page types that earn citations.** Every cited URL is sorted into a format (forum thread, video, review site, comparison, best-of list, FAQ, how-to, review, pricing, data and research, case study, docs, definition, news) by host, then title and path. The summary shows each format's share of citations and how many are the site's own. When a format earns at least 20% of citations and none of them are the site's, a recommendation suggests publishing one.
- **Best-of lists without you.** Cited pages that look like lists or comparisons (title or path) are fetched once per run, politely (robots.txt, 10 s, 600 KB, `SEOFixKitBot`), to see whether they name the brand and which competitors they name. Those that leave the brand out go into the report's link opportunities with the reason, and into the recommendations.
- **Forum threads.** `summary.forumThreads` lists up to 10 Reddit thread (`/r/<sub>/comments/<id>`) and Quora question URLs the answers cite, with count, the questions and engines citing them and how many of those answers named the brand. After a full run the judge model drafts a disclosed, non-promotional reply for the top 3 (`forumReplyPrompt`), from the site's facts only. Nothing is fetched from or posted to the forum.
- **Lost citations.** When a run finishes, a question-engine pair that cited the site last run and does not now, and a Google AI Overview that cited the site in a keyword's previous stored result and not in the latest (`serp_snapshots.ai_sources_json`), are listed. One alert goes out per run: the `ai_visibility.citation_lost` webhook (with `lost_count`, the true number of losses, and up to 20 rows, at least 5 of them AI Overviews when there are any), Slack, Teams, Discord or Google Chat (one line per question naming each engine that dropped the site and what it cites now) and an email unless the owner stopped audit emails.
- **Prompt ideas.** `GET /api/ai-visibility/sites/:id/ideas` suggests questions from Search Console questions in the latest audit, the AI follow-up searches (fan-out) for the report and the People Also Ask questions in stored Google results (`serp_snapshots.features_json`). No paid calls.

## Daily checks of top questions

Opt-in per site (Edit, "Check your top questions every day"). The first 1 to 3 tracked questions (Pro) or 1 to 5 (Agency) are asked once a day between weekly checks, inside a daily answer cap (`DAILY_ANSWER_CAP`: Pro 12, Agency 20). When questions × engines would pass the cap, each day asks as many engines as fit and rotates which ones by day (`dailyRunItems`), so every engine is still seen every few days. A daily check is skipped within 18 hours after a full check and 6 hours before one, so the weekly check covers its own day. Daily runs (`ai_visibility_runs.kind = 'daily'`) skip list fetches and recommendations; they feed the "Top questions, checked daily" strip (one dot per day for the last 7) and the lost-citation alert. Losses are measured against the newest answer for each question and engine, so a citation lost on a daily check is alerted once, not again on the next weekly check. Each lost citation names the page of the site that was cited before and the pages cited instead. For up to 3 losses per run (`WIN_BACK_LIMIT`), the judge model drafts a win-back: a heading and a 40 to 80 word answer built only from the site's facts, up to 3 follow-up questions, up to 3 concrete edits, and a ready `FAQPage` JSON-LD block (`faqSchema`), copyable from the card and sent with the webhook. About $0.002 a draft. Extra cost with the four original engines: about $9 per Pro site and $15 per Agency site a month at the cap.

## Look-alike domains in AI answers

Each full check lists cited domains that look like the brand's own (`shared/ai-lookalikes.js`, `summary.lookalikes`, up to 10):
- the same name with another ending (`acme.co`);
- look-alike characters (`acrne.com`, `acme1.com` read as `acmel`);
- one or two letters off (two only for names of 8 letters or more);
- the name plus a word such as reviews, login, support, coupon or official.

Subdomains of the brand's own domain and the tracked competitors are skipped, and names shorter than 4 letters aren't checked. The first look-alike goes to the top of "What to do next", and the site card warns with the list. It reads stored citations only, so it makes no extra calls.

## Sentiment by aspect, engine and competitor

The judge that already reads each answer naming the brand now also lists every opinion in it, for the brand and for each tracked competitor, as an aspect (price, quality, features, ease of use, support, reliability, speed, integrations, trust and safety, other) and a polarity (positive, neutral, negative) with a short note. It is the same call, so there is no extra cost. Brands the judge names that are not the brand or a tracked competitor are dropped, as are unknown aspects. Competitor opinions only come from answers that also name the brand.

Each full check rolls this up by aspect, engine and brand (`summary.aspects`): `rows` per aspect with counts and negative rate per brand and per engine, and `drivers`, the aspects with the most negative opinions of the brand, each next to the competitor rated best on that aspect, with the engines and two example notes. Tone also gets a per-engine split (`summary.sentiment.byEngine`). The page shows a "What drives negative opinions" card (lazy-loaded) with the drivers, tone by engine and the full aspect grid. When the brand trails the best competitor on an aspect by 20 points or more with at least two negative opinions, a "Fix how answers judge your …" step joins the recommendations. API: `GET /v1/ai-visibility/sites/{id}/sentiment`; MCP: `get_ai_sentiment`.

Tone and the top three negative topics (with the best competitor and an example) also appear in the client report's AI answers section (link, PDFs, portal). The Looker Studio AI dataset gains Positive tone, Negative tone and Top negative topic (`positive_rate`, `negative_rate`, `top_negative_aspect` on `GET /v1/looker/ai-visibility`; per-engine rows carry that engine's tone). When the share of negative or mixed answers rises 15 points or more between two full checks (with at least 5 judged answers in each), `summary.sentimentDrop` is set and the `ai_visibility.sentiment_dropped` webhook (and chat channels) fires with the engines that rose 15+ points and the top negative topic, plus an email unless the owner stopped audit emails.

When the brand's overall named rate falls 10 points or more between two full checks from the same country, by more than the 95% margin of error of the two checks, and with their 95% Wilson ranges not overlapping (`beforeRange`, `nowRange`), or a competitor that was level or behind now has a larger share of voice by the same test, `summary.visibilityDrop` is set (`before`, `now`, `margin`, `mentionDrop`, `share`, `overtakenBy`). The `ai_visibility.dropped` webhook (and chat channels) fires with it, plus an email unless the owner stopped audit emails. Both checks are compared like for like: only the engines and questions they share count (listed in `engines`), and no alert is sent when more than a fifth of the questions changed. On a local site where every area already raised `ai_visibility.area_dropped`, the area alert carries the same `visibility` object (with `overtakenBy` and `share`), and email, push, chat channels and webhooks that also take `area_dropped` get only that one alert. Chat channels, webhooks, Zaps and n8n triggers that take `ai_visibility.dropped` but not `area_dropped` still get it. When only some areas dropped, both alerts go out and only the overall one names the rival that overtook you. This works without local mode, and needs at least 5 answers in each check.

## Recommendation strength

Each answer scores how strongly it recommends the brand and each competitor (`shared/ai-recommendation.js`):
- 3, top pick: named first and called the best or recommended, or first in a numbered list.
- 2, recommended: praised or listed as an option.
- 1, mentioned: named only, or named with drawbacks.
- 0: not named.

The score is stored with each sample (`analysis_json.strength`). Each check's summary adds `recommendation`: per brand, top-pick and recommended rates and the average strength when named. The site card shows them as a table. When a competitor is the top pick in at least 15 points more answers than the brand, "What to do next" says so and what to change. It is read from the answer text, so it makes no extra calls.

## AI shopping agents that browse like Chrome

Agents such as ChatGPT agent, Perplexity Comet and Claude for Chrome load pages in a real Chrome browser, so they look like people. The log upload (`shared/agent-browsers.js`, called from `analyzeLogs`) picks them out in two ways:
- a Chrome user agent with a Web Bot Auth `Signature-Agent` header, named by its host (chatgpt.com, perplexity.ai, anthropic.com, google.com, amazon.com and others; other hosts are shown as they are);
- an agent token in the user agent, such as Comet or ChatGPT Atlas.

Plain Chrome visits count as people. For each agent the panel shows requests, product, cart and checkout requests, how many were refused (401, 403 or 429) and its top paths (`analysis.agentBrowsers`). A finding explains what to allow, and it is a warning when any request was refused. It reads the uploaded log only.

## Over-time chart

Each trend point (`trendPoint` in `worker/routes/ai-visibility.js`, the last 12 full checks) now also keeps `byEngine` (mention and citation rate per engine that answered) and `rivals` (each competitor's share of voice). The site card draws them as a line chart (`AiVisibilityTrendChart.jsx`, lazy loaded) with a toggle for Named, Cited and Share of voice. Named and Cited show one line per engine (up to 5). Share of voice shows the brand plus up to 4 competitors, in the order they were added. Hovering shows each value for that check. The site's chart notes (the same ones as the Search Console chart) appear as markers, and notes can be added and removed there. There's a table for screen readers and a CSV download. The same fields come back from `GET /v1/ai-visibility/sites/{id}/trend` and the MCP `get_ai_visibility_trend` tool. Checks finished before this change have no engine or competitor detail, so their points are gaps. No extra calls.

## Place in the source list

Each answer stores where the site and each competitor first appear in its list of cited sites (`sourceRank`, 1 = first, with `sources` = how many distinct sites it cited; in `analysis_json`). Each check's summary adds `sourcePosition`: per site, how often it is the first source, how often it is in the top 3, and its average place when cited. The site card shows this as a table. No extra calls.

## Products and prices in AI shopping answers

When a full check starts, it reads the products with an offer from the owner's latest audit of the site (Product structured data, up to 100, `shared/ai-product-mentions.js`) into the run's plan. Each answer is searched for each product's name, with or without the brand words, and for the first price stated just after it on the same line or list item ($, €, £, ¥, ₹ or a currency code). The matches are stored with the sample (`analysis_json.products`). Each full check's summary adds `products`: how many tracked products were named, in how many answers, and per product the engines that named it, the price the answers gave most often, the page's price, and how many answers gave a price more than 2% (and 50 cents) off. A wrong price adds a "What to do next" item. A price in another currency is not compared. The site card shows a "Your products in AI answers" table. Sites without Product markup get no table. No extra engine calls.

## Excluded from Google AI features?

Since 31 Aug 2026, Search Console has a setting that keeps a site out of AI Overviews and AI Mode. A site with it on gets no Google AI citations however good its pages are. After each full check, `googleAiExclusion` (`shared/google-ai-exclusion.js`) looks at the last 35 days of the owner's stored Google results for the site and at the Search Console AI import. It flags a likely exclusion when the site ranks in the top 10 for searches that show an AI Overview but is never one of its sources, and either Search Console shows 0 Google AI impressions over 28 days or more with 5 such searches ("strong"), or there's no import and at least 10 such searches ("possible"). Any AI impressions or any citation clear it. The summary keeps `googleAiExclusion`, and "What to do next" leads with the step to check the setting, plus nosnippet and max-snippet. It also says that Google-Extended doesn't control AI Overviews. No extra calls.

## Claim the business in ChatGPT

OpenAI's Business Hub (beta since 10 Nov 2026, https://chatgpt.com/business-hub) lets a business claim its ChatGPT profile, verify it (phone, business email, domain or Shopify, then an identity check), edit its details and connect a product feed. When ChatGPT named the brand in fewer than half of at least 3 answers in a check, "What to do next" links there. The local citation checklist lists "ChatGPT (Business Hub)" as a tier 1 listing to claim by hand, and the ChatGPT product feed note says to connect the feed in Business Hub. No calls, since Business Hub has no API or export yet.

## In client reports, emails and Looker Studio

When a site in a white-label report is also tracked here (same owner, with or without `www.`), the report shows an **AI answers** section built from the last 12 full checks (daily checks are left out): Named, Cited and Share of voice with the change since the previous check, a small Named and Cited line, a table by engine, the top four rivals by share, links lost (outside the noise band) and the top three next steps. The section appears in the client link, both PDFs and the agency portal. The AI Answer Readiness section then points to it instead of saying answers are not sampled. Scheduled client emails add one line, "AI answers: named in X%, cited in Y%, share of voice Z%", in all 16 client languages. Looker Studio has a fourth dataset, "AI visibility by check and engine", backed by `GET /v1/looker/ai-visibility` (one row per check for all engines together and one per engine; rates are whole percentages; filter by `site`, `from`, `to`).

## Local mode

For businesses that serve places (Edit, "Local business"). The owner gives what they are (for example "emergency plumber"), the business name on their listings if it differs from the brand, and up to 9 areas (`shared/ai-visibility-local.js`, `ai_visibility_sites.local_json`, migration 0199).

- **Questions.** Each area adds two questions, "What is the best {category} in {area}?" and "Which {category} near {area} do people recommend?". They are asked before the owner's own questions, within the 25-question limit. The listing name counts as a brand name.
- **Engines.** Per-site engine choice applies as usual. Google AI Mode is opt in: it is not in the default set, and other features (fan-out, explore, local checks on reports) never ask it. When picked, each answer is a DataForSEO AI Mode call made from the question's area (`location_name`; write areas as "City,Region,Country" so DataForSEO knows them), or from the site's first "Ask from" place for other questions, else the United States. Each call takes $0.004 from the owner's monthly data allowance (`monthlyAllowance`, the same one rank tracking uses) and is recorded as `dataforseo` spend. When the allowance runs out, the answer is stored as an error and no call is made.
- **Repeats.** The plan's repeat limit and answer cap apply, so asking each question more than once gives steadier per-area numbers.
- **Results.** Each full check's summary adds `areas` (per area: answers, named, cited, named and cited rates, and how many Google AI Mode answers named the business) and `directories` (Google Maps, Yelp, Tripadvisor, Facebook, Nextdoor, Yellow Pages, BBB, Angi, Thumbtack, Houzz, Foursquare, OpenTable, Zocdoc, Healthgrades, Avvo, Trustpilot, Checkatrade, Bark, Justdial and Reddit, with how many answers cited each). The site card shows both as a "By area" table.
- **Weekly alerts.** After each weekly check, an area whose named rate fell by at least 10 points and by more than the 95% margin of error of the two checks (`areaDrops`) is alerted: the `ai_visibility.area_dropped` webhook (and Slack, Teams, Discord or Google Chat channels) and an email unless the owner stopped audit emails.

## Did a fix move AI visibility

Each tracked site card has "Did a change move AI answers?" (`shared/ai-fix-verdict.js`, `worker/routes/ai-fix-verdict.js`). It judges the site's last 10 changes in 180 days, or one chosen day. Changes come from the site's chart notes: applied fixes, fix pull requests, Fix Packs and the owner's own notes.

- **Same questions only.** Answers from the window before the day are compared with the window after (28 days by default, 7 to 90). Only question and engine pairs asked on both sides count, so questions added later don't skew it. The day itself is left out.
- **Confidence.** Named and cited rates each get the change in points with a 95% interval: Wilson intervals for each side, combined with Newcombe's method. The verdict is `moved_up` or `moved_down` when the cited interval (or, if that is flat, the named interval) leaves zero, and `no_clear_change` otherwise. With fewer than 12 matched answers it is `no_baseline` (before) or `too_early` (after, with days to check back).
- **Other changes.** Google updates, other fixes and notes in the same window are listed beside the verdict, so a move isn't credited to the wrong change.
- **Cost.** It reads stored answers only, so it makes no engine calls. Answers are kept 180 days.
- **API and MCP.** `GET /v1/sites/{host}/ai-fix-verdicts?day=&window=` (app: `/api/sites/{host}/ai-fix-verdicts`) and the MCP tool `get_ai_fix_verdict`. Pro and Agency Workspace.

## Bing Topics Portfolio

Bing Webmaster Tools added a Topics Portfolio tab to AI Performance on 13 Oct 2026 (beta). It groups the queries Bing's AI answers cite the site for into topics and lists queries in those topics where other sites are cited and this one isn't. Bing has no API for it and its export columns are not documented yet, so the existing upload (`analyzeBingAiPerformance`, also the `bing_ai_citations` MCP tool) reads it by column meaning: a topic column and a query column, plus any of a citations count, an opportunity or gap flag, a "cited you" flag, or an "other sites cited" list. Rows flagged as gaps, rows that say the site isn't cited, or rows with no citations and other sites listed become `portfolio.gaps`, grouped by topic with the sites cited instead. Check the parser against a real export once one is available.
## Google rank and AI answers by topic

`GET /api/ai-visibility/sites/:id/topics` (`shared/ai-visibility-topics.js`, no paid calls) joins rank tracking with AI answers per topic. Topics are the owner's keyword groups, or keywords that share Google results when there are no groups. Each tracked question goes to the topic whose keywords it uses (a whole keyword counts 2, each shared word 1; at least 2 to match). Per topic: keywords in Google's top 10 and average rank, AI Overviews that cite the site (`serp_snapshots.ai_sources_json`, last 90 days), and the share of the latest full check's answers that name and cite the site. Each topic is read as "ranks, but AI skips you", "AI names you, Google doesn't rank you", strong or weak in both, or "no AI question yet". The site card loads it on demand ("Compare with Google rank by topic").

## Noise bands

AI answers change from ask to ask, so small moves are often chance. A lost citation is marked `withinNoise` when the question and engine were cited in only some asks before and a miss in this check's asks would happen at least a quarter of the time anyway (`lossWithinNoise` in `shared/ai-visibility-depth.js`: (1 − earlier cite rate)^asks now ≥ 0.25). Those losses still show on the site card with a "Within noise" badge, but they get no email, webhook or chat alert, don't count in the "Win back" recommendation and are drafted last. Every rate carries its 95% Wilson score range from the number of answers (`shared/rate-range.js`): `mentionRange` and `citationRange` overall and per engine in `byProvider`, `shareRange` on each share of voice row (out of all names counted), and `recommendedRange` and `topPickRange` on each recommendation row. `withRateRanges` adds them to stored summaries too, so older checks get them on read. The site card shows "Likely 38–55%" under each headline rate and the range beside share of voice and recommendations. It also shows how much the named rate, cited rate and share of voice moved since the last full check (`trendMove`, `site.moves` on the API, per engine in `site.moves.byEngine`) with both checks' ranges, and says "within normal variation" when the ranges overlap. Client reports show the ranges beside each rate and per engine, and label changes inside the overlap the same way (`withinNoise` in `clientAiVisibility`).

## AI Mode site card for your brand

Google AI Mode can show a site card (the site's link with sitelinks) for brand searches, apart from the written answer. `parseDataForSeoAiMode` keeps it as `siteCard {shown, domain, url, sitelinks}` and only sets `shown` from the answer itself, so a card alone never counts as an AI answer. When rank tracking checks AI Mode (paid plans, US, UK and India English), it also searches the brand name once per site and reports whose card shows: yours, a competitor's, another site's or none (`brandCard`, feature code `aimode_site`). One extra DataForSEO call ($0.004) inside the plan's monthly allowance, cached like the other AI Mode answers. DataForSEO doesn't document the card's item type yet, so any item whose type names a site, navigation or brand counts; check it against a real brand answer.

## Crawls per visit, by AI engine

The AI crawler panel joins the crawler beacon (`crawler_hits`) with visits from AI answers counted by the real-visitor script (`rum_ai_visits`) and shows, per engine, how many crawls it made for each visit it sent back over 4 weeks, with a weekly trend (`crawlToVisit` in `shared/crawl-referral.js`). Crawlers map to engines: GPTBot, OAI-SearchBot and ChatGPT-User to ChatGPT; PerplexityBot and Perplexity-User to Perplexity; ClaudeBot, Claude-SearchBot and Claude-User to Claude; Google-Agent to Gemini; MistralAI-User to Mistral; Meta-ExternalAgent to Meta AI. Bingbot is left out because it mostly serves Bing search. A falling number means the engine sends more visitors for the same crawling. No extra calls.

## AI crawlers and AI referrals on the API and MCP

- `GET /v1/sites/{host}/ai-crawlers` (MCP `get_ai_crawlers`): the beacon summary above, including crawls per visit. Returns `connected: false` with setup steps when there is no beacon.
- `GET /v1/sites/{host}/ai-referrals?period=7d|28d|90d` (MCP `get_ai_referrals`): reads the site's connected GA4 property (read-only). Returns AI assistant sessions and key events by source and landing page, key events per session for AI visitors against organic search, up to 20 pages with Google organic visits but no AI visits (`strongInGoogleNoAi`), and crawls per visit when a beacon is installed. Up to 100 reports a day per account. Both need an API key and a paid plan.
- `GET /v1/sites/{host}/clarity?days=1-90` (MCP `get_clarity_insights`): the daily Microsoft Clarity snapshots for the site (Data Export API, imported once a day, at most 6 of the project's 10 daily exports): sessions, sessions Clarity tags as AI referrals by engine and day, and pages with rage clicks, dead clicks, quick backs, script errors, error clicks or excessive scrolling. Clarity's AI sessions are kept apart from GA4 and real-visitor counts and appear as `clarity_sessions` in the Looker and BigQuery AI traffic rows. Reads stored days only.

## AI traffic in client channels

`aiTrafficForReport` (`worker/lib/ai-traffic.js`) feeds an **AI traffic** section to the white-label report (link, both PDFs, portal report), a compact block per site on the portal home, and one line in scheduled client emails: AI assistant sessions and key events by engine from the GA4 pull saved with the audit (`searchPerformance.aiReferrals`), crawler visits and crawls per visit per engine over 4 weeks (`crawlToVisit`), and the latest 28 days of imported AI Overview impressions, AI Overview and AI Mode clicks with CTR (Search Console reports clicks since 1 Dec 2026; the clicks and CTR tiles show only when clicks are above 0, so older imports show none) and Bing Copilot citations (`gsc_ai_history`). Each part shows only when it has data; with none the section is left out. Strings are in all 16 client languages. `aiTrafficRows` gives one row per day, site and engine (`day`, `host`, `engine`, `sessions` from `rum_ai_visits`, `crawls`, `ai_impressions`, `ai_clicks` from `gsc_ai_history.clicks`) for `GET /v1/looker/ai-traffic` (Looker **AI traffic by day and engine**) and the BigQuery `ai_traffic` table (finished days only, own day cursor). Each export re-reads the last 3 finished days (the crawler beacon accepts hits up to 2 days old) and every day of a `gsc_ai_history` import whose `imported_at` is newer than the last finished pass (`ai_traffic_at` in the cursors; `ai_traffic_pass` holds the pass start while a capped read pages through). A re-read day is sent again as whole rows stamped with that run's `exported_at`, which is part of the insert key (host + day + engine + exported_at), so BigQuery's short insert dedupe never drops a replacement. Columns whose source has been purged go out as NULL (`keptTrafficRow`: `sessions` past `RUM_KEEP_DAYS`, `crawls` past `CRAWLER_HITS_KEEP_DAYS`), so a late import never overwrites real visits with 0. BigQuery rows are append-only: the `ai_traffic_latest` view (made or updated by `ensureSchema`, `BIGQUERY_VIEWS`) takes, per day, host and engine, the newest non-NULL value of each column (`ARRAY_AGG(... IGNORE NULLS ORDER BY exported_at DESC LIMIT 1)`). Rows sent before `exported_at` existed have it empty and lose to any newer value. Search Console numbers never go to an AI model.

## API and MCP

API key, Pro or Agency Workspace: `GET /v1/ai-visibility/sites`, `GET /v1/ai-visibility/sites/{id}`, `GET /v1/ai-visibility/sites/{id}/trend` and `POST /v1/ai-visibility/sites/{id}/run` (the same 24-hour limit as Check now) serve the same data as the app. `POST /v1/ai-visibility/explore` asks one question of the chosen engines: without `confirm` it returns only the estimate (answers, provider cost, answers left today); with `confirm: true` it asks and returns each answer, its sources and, given `brand` or `host`, whether it names and cites the brand. Explore answers are capped per day (`EXPLORE_DAILY_ANSWERS`: Pro 20, Agency 60; table `ai_visibility_explores`). MCP tools: `get_ai_visibility`, `get_ai_visibility_trend` and `ai_visibility_explore`.

Setting up over the API and MCP (`POST /v1/ai-visibility/sites`, `PATCH /v1/ai-visibility/sites/{id}`, MCP `track_ai_visibility` and `update_ai_visibility`) takes engine keys (`openai, anthropic, perplexity, gemini, xai, meta, brave, google_ai_mode`). `chatgpt`, `claude`, `grok`, `meta ai` and `ai mode` are accepted as aliases (`engineKey` in `shared/ai-visibility.js`). Any other name is refused with a 400 (`UNKNOWN_ENGINE`), and a list where none of the engines are on gets `ENGINES_OFF`. Both list the engines that are on, so a choice is never quietly swapped for the defaults. The same calls also take `personas`, `places`, `repeats`, `dailyTop` (daily top-question checks, 0 turns them off) and `local` (local mode, null turns it off). `DELETE /v1/ai-visibility/sites/{id}` (MCP `untrack_ai_visibility`, which needs `confirm: true`) stops tracking and deletes the history. `POST /v1/ai-visibility/sites/{id}/run` (MCP `run_ai_visibility`, which needs `confirm: true`) starts a check now, once per 24 hours. `GET /v1/ai-visibility/sites/{id}/ideas` and `/topics` (MCP `get_ai_visibility_ideas` and `get_ai_visibility_topics`) serve the question ideas and the topic comparison. `GET /v1/ai-visibility/sites/{id}/consensus` (MCP `get_ai_consensus_check`) serves the consensus check: the claims the site makes about itself in its latest report, which ones outside sources back up (sites cited by stored answers that repeat the claim, saved brand mentions, imported backlink anchors), and 3-5 sites to pitch for each claim only the site makes, chosen from domains AI already cites for related questions (`shared/ai-consensus.js`). It makes no engine or AI calls.

## Switching it on

Pay-per-call APIs only, no subscriptions. Nothing runs and nothing is billed until a key is set, and only sites of owners with an active paid plan are ever sampled (Pro: 3 sites, Agency: 25; 25 questions per site; weekly; one manual re-check a day). Google AI Overviews come from rank tracking (DataForSEO, see docs/rank-tracking.md); lost AI Overview citations are read from its stored results. Each engine turns on independently:

| Engine | Secret | Default model (override) |
| --- | --- | --- |
| ChatGPT | `AI_VISIBILITY_OPENAI_API_KEY` | `gpt-5-mini` (`AI_VISIBILITY_OPENAI_MODEL`) |
| Claude | `AI_VISIBILITY_ANTHROPIC_API_KEY` | `claude-opus-5-5` (`AI_VISIBILITY_ANTHROPIC_MODEL`; `claude-haiku-5-5` is about 5x cheaper) |
| Perplexity | `AI_VISIBILITY_PERPLEXITY_API_KEY` | `perplexity/sonar` on the Agent API, `/v1/agent`, with web search forced (`AI_VISIBILITY_PERPLEXITY_MODEL`; a bare `sonar` is read as `perplexity/sonar`) |
| Gemini | `AI_VISIBILITY_GEMINI_API_KEY` | `gemini-3.5-flash-lite` (`AI_VISIBILITY_GEMINI_MODEL`) |
| Grok | `AI_VISIBILITY_XAI_API_KEY` | `grok-4.7` on the xAI Responses API with `web_search` (`AI_VISIBILITY_XAI_MODEL`) |
| Meta AI | `AI_VISIBILITY_META_API_KEY` | `muse-spark-1.3` on Meta's Model API (`https://api.meta.ai/v1/responses`) with the `web_search` tool (`AI_VISIBILITY_META_MODEL`). About $1.25 / $4.25 per million tokens plus $2.50 per 1,000 searches, so roughly $0.006 an answer. The answer is read the way the OpenAI Responses API is read (message text, `url_citation` notes, or `output_text`). Check it against one live answer when the key is first set. |
| Brave top 10 | `BRAVE_SEARCH_API_KEY` | Brave Web Search, top 10 results read as the answer (`BRAVE_SEARCH_COUNTRY`, two letters, optional). Brave's index feeds several AI engines' web search. |
| Google AI Mode (opt in per site) | `DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD` | DataForSEO's live AI Mode results, asked from the site's local areas. Never asked unless a site picks it. |

### ChatGPT and Gemini through the answer scraper

With the DataForSEO login set, ChatGPT and Gemini are on even without their API keys, because DataForSEO's LLM Scraper reads the answer the consumer app shows, sources included. That is closer to what buyers see than an API answer, and cheaper:

- Scheduled weekly and daily runs post each ChatGPT and Gemini question to the scraper's standard queue (about $0.0012 an answer, back within 45 minutes) and collect it on a later tick. The run finishes once every queued answer is in; one still missing after 2 hours counts as an error. Each queued answer is charged to the owner's monthly data allowance, and when that is used up, or the queue refuses the task, the question goes to the engine's API instead. Without a key it goes to the live scraper, which is charged to the same allowance at $0.004; when the allowance can't cover it, the answer is stored as an error and nothing is asked. A queued task the scraper rejects (any status other than 20000) gives its $0.0012 back with `refundSpend`; one that times out or comes back empty was billed and stays charged.
- ChatGPT scraper tasks (queued and live) send `force_web_search: true`, so the app searches and cites like the API path does. Gemini has no such field. Each scraped answer stores `via: "app"` in `analysis_json` (API answers read as `api`). When a lost citation's earlier answer and this week's came by different methods, `lostCitations` marks it `methodChange {from, to}` and `withinNoise`, so the switch-over week sends no false alerts.
- ChatGPT scraper answers carry `fan_out_queries`, `search_results` and `brand_entities`. `parseLlmScraper` keeps up to 10 searches (`fanOut`), up to 20 retrieved pages that weren't cited (`retrieved`) and up to 10 brand names (`brands`) in `analysis_json`. The summary adds `appSearches` (searches per question), `retrievedNotCited {own, rivals}` (pages on your host or a tracked competitor's host that were read but not cited) and `appBrands` (`tracked` false for brands you don't track), shown in the lazy `AiAppSearches` card. Question ideas use these real searches as `fan_out` ideas in place of the report's simulated follow-ups whenever any exist.

### ChatGPT search verdict

`summary.chatgptVerdicts` says, for each tracked question, where ChatGPT stopped in this check. It is worked out from the answers already stored, with no extra engine calls (`chatgptVerdicts` in `shared/ai-visibility-depth.js`). Each ChatGPT answer gets one verdict (`chatgptSampleVerdict`):

- `cites`: the answer cited the site.
- `found_not_cited`: a page on the site was among the pages it retrieved, but not cited.
- `not_found`: it searched, but none of the site's pages came back.
- `no_search`: it answered without a web search.
- `unknown`: no search data, so no guess. Older API answers, API answers that report a search without its sources, and failed asks land here.

App answers (the answer scraper) count as searched when they carry fan-out searches, search results or sources; with none of these, the verdict is `no_search`. API answers record `searched` from the Responses API's `web_search_call` items, the queries it ran (`searches`) and, through `include: ["web_search_call.action.sources"]` on the same call, the pages they returned (`retrieved`, with `sourcesListed`). The question's verdict is the furthest stage any of its ChatGPT answers reached in the check, with `counts` per verdict, `answers`, `via` (`app`, `api`), up to 10 `searches`, up to 3 own `pages` it read and a one-line `next` step: build off-site mentions and consistent entity facts for `no_search`, target the listed searches for `not_found`, make the retrieved page easy to quote for `found_not_cited` (`winBack` is true and the step points to the draft when that question has a ChatGPT win-back draft under lost citations), and keep it for `cites`. Rows are ordered `found_not_cited`, `not_found`, `no_search`, `unknown`, `cites` (up to 25), with `totals` per verdict. Checks saved before this existed get it on read from their stored answers in `GET /v1/ai-visibility/sites/{id}`; `GET /v1/ai-visibility/sites/{id}/trend` returns it as `latest.chatgptVerdicts`. The site card shows it in the lazy `AiChatgptVerdicts` card (hidden when every question is `unknown`).
- On-demand questions (explore, fan-out, local checks) need an answer straight away, so they use the engine's API when its key is set, and the scraper's live mode (about $0.004) when it isn't. Explore and fan-out calls, live scraper or API, are charged to the customer's own monthly allowance and stop only when it is used up.
- The judge that reads sentiment and wrong facts still needs a real OpenAI, Gemini, Claude or Grok key.
- Set `AI_ANSWER_SCRAPER=false` to stop using the scraper; ChatGPT and Gemini then need their API keys again.

Google stopped serving `gemini-2.5-flash` under its own name on 1 Dec 2026 (requests were rerouted to `gemini-3.5-flash-lite`), so both Gemini defaults name that model directly, at the same price. Set `AI_VISIBILITY_GEMINI_MODEL=gemini-3.8-flash` to sample the newer Flash model, at about 2.5 times the token cost.

The judge models can be changed with `AI_VISIBILITY_JUDGE_OPENAI_MODEL` (default `gpt-5-mini`), `AI_VISIBILITY_JUDGE_GEMINI_MODEL` (`gemini-3.5-flash-lite`), `AI_VISIBILITY_JUDGE_ANTHROPIC_MODEL` (`claude-haiku-5-5`) and `AI_VISIBILITY_JUDGE_XAI_MODEL` (`grok-4.7`).

```sh
npx cf secret put AI_VISIBILITY_OPENAI_API_KEY
```

## Cost per tracked site

20 questions, weekly (about 4.3 runs, 86 answers per engine per month), list prices on 2026-12-01, estimated in `PROVIDER_UNIT_COST_USD`:

| Engine | Per answer | Per site per month |
| --- | --- | --- |
| ChatGPT | ~$0.02 | ~$1.71 |
| Claude (Opus 5.5) | ~$0.05 | ~$4.29 |
| Perplexity | ~$0.008 | ~$0.69 |
| Gemini | ~$0.04 | ~$3.43 (first 1,500 grounded calls a day are free) |
| Grok | ~$0.03 | ~$2.57 |
| Brave top 10 | ~$0.005 ($5 per 1,000 searches) | ~$0.43 |

All four original LLM engines: about **$10 per site per month**; Grok and Brave add about $3, and Meta AI about $0.50. Judge reads add at most about $0.70 (one per named answer). Repeat asks are capped per run by plan. The page shows the live estimate for the engines that are on.

## AI follow-up searches (fan-out) on a report

`POST /api/reports/:id/fan-out` (`worker/routes/fan-out.js`) asks one engine, the cheapest configured in the order Perplexity, Gemini, ChatGPT, Claude, which narrower searches it would run to answer each of up to 5 pages' seed question. The seed is the page's busiest Search Console query, or its H1 when no query rows exist. Each search is then scored against the page's own words (`shared/aeo-signals.js` `parseFanOut`, `fanOutCoverage`), and the result becomes an AI Answer Readiness repair card.

With the DataForSEO login set (the answer scraper on), the route asks the ChatGPT app each page's seed question directly instead of the meta-prompt, and stores the searches it actually ran (`fan_out_queries`) as that page's follow-up searches. Each page row gets `onPage`: `cited` when ChatGPT cited the page, `read` when it retrieved the page but cited others, `not_found` otherwise. The result's `method` is `app`; the meta-prompt path stays as `suggested` for setups without the scraper. Both paths ask from the site's search country (the one picked for rank tracking, else the domain's country), and the result's `askedFrom` names it. Each call is a $0.004 live scraper call against the global daily ceiling. Explore answers from the ChatGPT app also return `fanOut`, `retrieved` (with `own` when `host` is sent) and `brands`.

- Paying owners only: an active Fix Pack (`paid_owners`) or a Pro or Agency Workspace entitlement. Unpaid owners see it locked and no engine is called.
- Each run costs at most 5 engine calls (about $0.04 on Perplexity). A report runs at most once every 7 days. The `report_fan_outs` row is claimed with a conditional upsert, so two clicks at once pay once. A failed run can be retried right away.
- The owner's email never goes to an engine. Account deletion removes the rows.

## Agent readiness (level 0 to 5)

Every audit now levels the site for AI agents, not just crawlers:

1. Reachable: answer and search bots are allowed and not blocked at the firewall.
2. Readable: text is in the HTML and no page sends more than 100,000 tokens of HTML.
3. Discoverable: a sitemap or a homepage `Link` header points agents at the pages.
4. Markdown: the homepage answers `Accept: text/markdown` with Markdown.
5. Actionable: stores publish `/.well-known/ucp` or WebMCP forms; SaaS sites publish an API catalog, MCP server card, agent card or a Personal Agent Protocol `poppy.json`; content sites pass once 1 to 4 pass.

The audit fetches the homepage with `Accept: text/markdown`, reads the `Link` header, and probes `/.well-known/api-catalog` (RFC 9727), the MCP server card, the A2A agent card, agent skills, `ai-catalog.json`, OAuth discovery, `/.well-known/poppy.json` and UCP. A file counts only when it answers 200 with a JSON object, so single-page apps that answer every path with HTML don't pass. It also asks the site's NLWeb endpoint (`GET /ask?query=What do you offer?&streaming=false`) and reports whether it answers with schema.org items, from either the reference server's `results[].schema_object` or the spec's `_meta` plus `content` shape (`nlwebAnswer`). NLWeb is optional and does not change the level. `poppyManifest` checks a Poppy file (the open Personal Agent Protocol) the way the 1.0 spec and client SDKs do: `protocol_version` (a 0.x file is flagged as outdated unless `supported_versions` maps `"1.0"` to a 1.0 file, and every `supported_versions` URL must be https on the serving host), `organization.domain` equal to the serving host including any non-443 port, `organization.name`, no redirect off the well-known path, at least one of `agent`, `apis` or `web`, https endpoints (including `web.browser_session_endpoint` and `tasks.endpoint`), and from 1.0 a `description` on each `agent.protocols` entry. When `auth.issuer` is set the audit also fetches `/.well-known/oauth-protected-resource` and checks that its `resource` is exactly `https://{organization.domain}` and its `authorization_servers` list the issuer; with `auth.disabled` it flags `signed_in` access and the `mediated-sign-in` extension. API types other than `openapi` and `mcp` are skipped, as the spec tells agents to do. A file that fails becomes the `agent-readiness-poppy` repair. Each page records its HTML and Markdown token counts and any WebMCP `toolname` forms.

Repairs: heavy pages (warning), Markdown not served on pages over 5,000 tokens, no discovery path, search/cart/booking forms without WebMCP attributes, and stores with no UCP profile. The generated edge Worker and the WordPress plugin (1.2.0) now serve Markdown to agents that ask for it, add `Vary: Accept`, and send a `Link` header for the sitemap and llms.txt on the homepage.

Google-Agent, MistralAI-User and Meta-ExternalAgent are now recognised in log files and by the crawler beacon.

## Why bots came, and when they stop

Every crawler is tagged with its purpose: search engines, AI training (GPTBot, ClaudeBot, Meta-ExternalAgent, CCBot, Bytespider, Amazonbot), AI search index (OAI-SearchBot, PerplexityBot, Claude-SearchBot, meta-webindexer, Amzn-SearchBot) or fetched for a person's question (ChatGPT-User, Claude-User, Perplexity-User, Google-Agent, Google-GeminiNotebook, MistralAI-User, Meta-ExternalFetcher, Amzn-User). The crawler snippet panel and the log upload both show visits by purpose, and list pages read only for training, which no AI answer can cite until an AI search crawler fetches them.

**Read but never cited.** When the site is also tracked in AI visibility, the crawler snippet panel joins the pages AI crawlers fetched in the last 30 days (`crawler_hits`, errors left out) with the site's own URLs cited in tracked AI answers in the last 90 days (`ai_visibility_samples.citations_json`) and lists the pages read but never cited, those fetched for a live question first (`crawledNeverCited` in `shared/crawler-beacon.js`). No extra calls.

Log uploads read Apache and Nginx combined logs, Cloudflare Logpush JSON, Vercel log drain JSON, Fastly JSON, and CloudFront or IIS logs in the W3C format (with their `#Fields` line), plain or gzipped.

A daily job (`runSilentCrawlerAlerts`) checks each site with the snippet installed. When Googlebot, Bingbot or an AI answer crawler made at least 14 visits in the seven days before and none in the last two, paying owners get one email and a `crawlers.silent` webhook (also posted to Slack, Teams, Discord and Google Chat channels). The alert says whether other crawlers still arrive, which tells a blocked crawler apart from a removed snippet. It fires again only for a crawler that recovered and went quiet again. Columns: `crawler_beacons.silent_json` and `silent_checked_on` (migration 0138).

The real-visitor script also counts visits from AI browsers that name themselves in the user agent or client hints (Comet, ChatGPT Atlas, Genspark, Fellou) alongside visits from AI answers. Most AI browsers present a plain Chrome user agent, so this undercounts; referrers from perplexity.ai and chatgpt.com are still counted as before.

## Crawler rules from the rulebooks (sweep 7)

- **Robots.txt errors.** A 5xx or 429 robots.txt is critical, because Google then treats the whole site as off-limits. An unreachable file is a warning. A file over 500 KiB is flagged, because Google ignores the rules past that point (`ROBOTS_MAX_BYTES`).
- **Google's product crawlers.** Googlebot-Image, Storebot-Google (stores only) and Google-CloudVertexBot are checked on their own robots.txt groups, but only while Googlebot itself is allowed.
- **Crawler-specific meta tags.** `<meta name="googlebot" content="noindex">` now counts as noindex for indexability. `unavailable_after`, `noimageindex` and `indexifembedded` without `noindex` get notes. Bing's `noarchive` and `nocache`, which limit Copilot's use of a page, get a note too (`robotsMetaNotes`).
- **No-training signal.** `Content-Usage: train-ai=n` (IETF aipref) is read from robots.txt and from a response header (`contentUsageOf`). A notice explains that per-crawler robots.txt rules override it while training crawlers are still allowed.
- **AI manipulation.** `shared/ai-manipulation.js` finds instructions to AI assistants hidden in comments, attributes or hidden elements, and "summarize with AI" links whose prompts ask the assistant to remember, trust or recommend the site. Bing's guidelines treat both as abuse.
- **Bot verification.** Claude's bots are checked against `claude.com/crawling/bots.json`, Perplexity-User against `perplexity-user.json`, and Google-Agent against Google's user-triggered fetcher lists. OAI-AdsBot is classified in logs with purpose `ads`. In the paid-ads checks it is flagged when robots.txt blocks it on a site that runs ads, or when a robots.txt group names it.

## Brand authority score

Each audit scores how easily search engines and AI assistants can confirm who the brand is, from free public sources only (`shared/brand-authority.js`, `report.brandAuthority`). Signals:

- Wikidata item whose official website is the domain: 15.
- Wikipedia article linked from it: 20.
- Extra Wikipedia languages: 2 each, up to 10.
- Wikipedia readers in the last 30 days, from the Wikimedia pageviews API: 5, 10 or 15 at 100, 1,000 and 10,000.
- Official profiles linked through homepage Organization `sameAs` or Wikidata (X, LinkedIn, Facebook, Instagram, YouTube, TikTok, GitHub, Crunchbase, Reddit, Product Hunt, DEV, Indie Hackers, Capterra, G2, AlternativeTo, SaaSHub, Wellfound, Medium, Substack, app stores, Yelp, Trustpilot and others; Wikidata's GitHub (P2037) and Crunchbase (P2088) IDs count too): 3 each, up to 15.
- YouTube channel from Wikidata (P2397) or a `youtube.com/@handle` in `sameAs`, read with the YouTube Data API (`YOUTUBE_API_KEY`, 1 quota unit): 10, plus 5, 10 or 15 at 1,000, 10,000 and 100,000 subscribers.

Without a YouTube key that signal is left out and the score is out of the rest. LinkedIn and Reddit count only as linked profiles, with no API calls, and there are no Google lookups. The report shows the panel to paid plans, with the three changes that would raise the score most and up to six free profiles worth adding (`report.brandAuthority.missing`). Those depend on the kind of site, read from the homepage's schema types: software (SoftwareApplication or WebApplication) gets Product Hunt, G2, Capterra and similar; a local business gets Yelp, Facebook and Trustpilot; a store gets Trustpilot, Instagram and Pinterest. LinkedIn, Crunchbase, X and YouTube are suggested to every site. The teaser shows the score only.

## AI answers in the live content editor

Once a brief is open in the report's live content editor, an "AI answers" card (optionally with the page's address) shows, for that search term (`shared/editor-ai-visibility.js`):

- The tracked AI questions that match it: the whole phrase in the question, or at least 60% of its words.
- For each engine, whether it named or cited the site.
- The site's own pages and rivals' pages those answers cite.
- Whether the given page is cited, and for which questions.
- Lost citations on the topic or for that page, with noise marked.
- The Google AI Overview result for the term, from rank tracking or saved Google results.

It reads only the latest full check and stored results, so it makes no engine or Google calls. Routes: `GET /api/reports/:id/content-ai-visibility?keyword=&url=` and, for the WordPress and Docs sidebars or agents, `GET /v1/content-ai-visibility?site=&keyword=&url=`.

## AI search history (Search Console and Bing AI imports)

Search Console's generative AI data (Performance, Generative AI; rolled out worldwide by 31 Aug 2026) is in the Search Analytics API as `scope: "GENERATIVE_AI"` (values `SCOPE_UNSPECIFIED`, `OVERALL`, `GENERATIVE_AI` in the searchconsole v1 discovery doc). The daily traffic-alert pass (`worker/lib/traffic-alerts.js`) calls `syncGenerativeAiDays` (`worker/lib/gsc-ai-sync.js`) for each linked site: type web, dimension date, final data, from 18 May 2026 on the first run and from a week before the newest pulled day after that; days with no row up to the newest settled day are stored as 0. Pulled rows go into `gsc_ai_history` (source google, exact, `origin = 'api'`), so the AI search card, AI traffic rows, alerts and BigQuery read them unchanged. Imports skip `origin = 'api'` days and clears leave them; after a pull, any imported weekly or monthly totals in range are spread again over the days left. The query API and `gsc_query` take `scope: "generativeAi"` (no query dimension or filter, no position, searchType web, webMultimodal or discover, start clamped to 18 May 2026).

Bing Webmaster Tools' AI Performance report has no API, and Google imports still cover sites without a Google connection, so the sites page has an "AI search history" card that imports their exports (`shared/ai-search-performance.js`, `worker/routes/ai-search-performance.js`).

Platform properties (verified Instagram, TikTok, X and YouTube accounts, `siteUrl` prefix `sc-creator-profile:`) are listed with `kind: "platform"` by `/v1/search-console/properties`, kept out of the website property picker, and shown on the Google data card with 28-day clicks and impressions (`GET /api/google/platforms`). They query like any property.

- **Formats.** Google: the CSV, the Excel file or the zip of CSVs (`shared/zip-read.js` reads zips and .xlsx). Bing: the CSV.
- **How columns are read.** Tables are recognised by meaning: a date, page, country, device, query or appearance column, plus impressions and, if present, clicks. When the chart has one impressions column per surface (for example AI Overviews and AI Mode), each is kept and they are summed. "~" and "-" read as 0, as Google's help page says. Google's export column names aren't documented, so check against a real export.
- **Export shapes.** The date column may be a day, an hour (`Hour`, `Date (hour)` or times in a `Date` column), a week (`Week`: a start day, a range such as "Nov 30 – Dec 6, 2026", "Week of …" or `2026-W48`), a month (`Month`: "Nov 2026", "11/2026", "2026-11") or any range. Day-first dates (28/11/2026, 28.11.2026) are told apart from US ones by any part over 12. With none, both orders are tried: the one whose days are in the past and a day or a week apart wins, then the shorter span; if both still fit, the import is refused (`ambiguous_dates`) and asks for the CSV with ISO dates. In comparison headers, orders with an end in the future are dropped and periods of equal length are preferred. Dates without a year take the latest year that isn't in the future.
- **Hours.** A 24-hour export is the last 24 hours in the browser's time zone (times with an offset are moved to Pacific, like the daily totals). Hours are summed per day. A day without all 24 hours is a part-day: `estimated = 1` and `hours` (migration 0231) is a bitmask of the hours it holds. A later 24-hour export adds only the hours it doesn't hold yet, and the day becomes exact (`estimated = 0`, `hours` NULL) once all 24 are in. A part-day never replaces an exact day. `aiSearchShare` leaves part-days out (`partDaysLeftOut`), and the white-label AI totals (`answerTotals`) end their 28-day window at the last whole day and carry `estimated` when the window holds estimates ("includes estimated days" in every client language).
- **Weeks, months and ranges.** Each total goes to `gsc_ai_periods` (first day, last day, impressions, clicks; migration 0231). The range is the one in the cell, or a week or calendar month from the start day, cut at the next row and at today. Spread days are worked out again on every import that touches the period: periods are taken finest first, and each total, less the exact days, part-days and finer periods inside it, is spread evenly (whole numbers, never below 0) over its remaining days. So exact days imported before or after a weekly export never inflate the week, and a month never flattens the weeks inside it. A `Date` column is read as weekly or monthly only with at least 3 rows exactly a week or a calendar month apart; otherwise the rows stay days, and `looksWeekly` is set when the gaps are whole weeks. The response has `spreadFrom` (week, month or range), `estimatedDays` and `periods`.
- **Comparisons.** Columns marked previous, prior, change, difference, vs or same period are dropped. Columns that differ only by a date range or by this/last week are periods: the one whose range starts after the other ends wins (each numeric order the header allows is tried, and they must agree), else the one named this or current, else the one not named last. `previousPeriodSkipped` is set; when no rule decides, the first column is kept and `periodUnclear` is set.
- **Storage.** Daily numbers go to `gsc_ai_history` (impressions, clicks, citations per site, source and day; migration 0198) and are kept after Google's 16-month cutoff. `estimated` (migration 0230) is 1 for spread days and partial hours. An exact import replaces the same days, and a Google export's missing days between its first and last day are stored as exact 0 (Search Console lists only days with data). An estimated day replaces only an estimated day, and a partial day is written only where nothing is stored (`saved.kept` counts the days left as they were). `estimated` is shown on the history API's daily rows (`estimatedDays` counts them), and as `ai_estimated` in the Looker rows, the Looker Studio connector and the BigQuery `ai_traffic` table. The latest import's summary (top pages, countries, devices, queries and the notes above) goes to `gsc_ai_imports`, so the card shows the notes after a reload. Help article: `/docs/ai-search-history`.
- **AI share of Search Console.** For Google imports, the card and API (`share`) compare the AI days with the site's stored Search Console totals for the same days (`search_history`): AI share of impressions and clicks, AI click rate against the overall click rate, and the same by month (`aiSearchShare`). It needs the site's Google connection to have stored daily totals.
- **Bing uploads.** Uploads from the report's AI crawler panel are now stored the same way (source `bing`).
- **API and MCP.** `GET`, `POST` and `DELETE /v1/sites/{host}/ai-search-performance` (raw body, or JSON with `csv` or `base64`; `?source=google|bing`; `DELETE` takes optional `source`, `from` and `to` to undo a wrong import). MCP tools: `gsc_ai_performance` (read), `import_ai_performance` and `clear_ai_performance`. Paid plans.

## Search country

Each run asks from the site's search country (`siteMarket` in `worker/lib/site-market.js`: the `rank_device_sites.market` the owner picked, else the domain's country). It is read once when the run starts and stored on the plan, the run summary (`summary.market`) and every sample (`ai_visibility_samples.market`, migration 0219). `shared/ai-visibility-market.js` maps it to engine settings: `user_location: { type: "approximate", country }` on the OpenAI and Claude web search tools, `user_location.country` on Perplexity's agent web search tool, Brave's `country`, and Google AI Mode's `location_code` and `language_code` (language from `KEYWORD_MARKETS`). xAI, Gemini and Meta have no location setting, so they ask without one. A persona place or local area overrides the country. Trend points, the client report, lost citations and tone or area drops only compare runs asked from the same country (runs from before this change count as matching). The page shows "Asked from: United Kingdom". One country per site, so no extra calls. One-off explore asks (`POST /v1/ai-visibility/explore`, MCP `ai_visibility_explore`) use the same mapping: an optional `country` wins, else the `host`'s search country, else no location; `estimate.askedFrom` echoes it. The site views return `market`, and the BigQuery `ai_visibility` table has a nullable `market` column so rows from before and after a country change can be told apart.

## AI search volume and any-brand mentions

Pay-per-call DataForSEO AI Optimization data, off until `DATAFORSEO_LOGIN`/`DATAFORSEO_PASSWORD` are set (and `PAID_RESEARCH` isn't `false`), charged to the plan's monthly data allowance through `withAllowance` in `worker/lib/paid-research.js`, so the existing per-plan and daily caps apply. Parsing lives in `shared/ai-prompt-demand.js`.

- `POST /v1/ai-visibility/sites/{id}/prompt-volumes` (MCP `ai_prompt_volumes`): `ai_optimization/ai_keyword_data/keywords_search_volume/live` for the tracked questions plus optional `keywords` (50 max) in the site's search country. $0.01 + $0.0001 a keyword, cached 30 days in R2.
- `POST /v1/ai-visibility/mentions` (MCP `ai_mentions_lookup`): estimate first, then `llm_mentions/target_metrics`, `top_mentioned_pages` and `timeseries_new_lost` (6 months, monthly) for a domain or brand keyword on `google` (AI Overviews, any covered country) or `chat_gpt` (US English only). About $0.30 a lookup, cached 7 days. Pages and new/lost are best effort; a failed call is refunded.

