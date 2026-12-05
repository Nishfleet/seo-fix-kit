# Local depth

Runs inside each paid audit when the site has local details (entered, or from a connected Google Business Profile).
Built in `shared/local-depth.js` (pure rules), `worker/lib/local-depth.js` (snapshots, local AI answers),
`worker/lib/review-replies.js` + `worker/routes/review-replies.js` (review replies), panel
`src/pages/report/LocalDepthPanel.jsx`.

- **Ask Maps readiness**: scores the Business Profile on what Gemini in Maps answers from: description length,
  extra categories, services, hours, attributes, recent photos, an Update in the last 30 days, and answered
  reviews. Needs the Business Profile connection (reads attributes, media and localPosts).
- **Share of local voice**: from the Maps rank grid, how often you are top 3, the top competitor per keyword and
  who leads at each point. Compared with the previous run (table `local_snapshots`, last 12 kept per site).
- **Same address**: other Maps listings on the same street address (one extra Maps places lookup, $0.003,
  cached 6 days, inside the plan's data allowance), flagged harder when they share your category.
- **Local AI answers**: asks the cheapest configured AI engine "Who are the best {keyword} in {city}?" for 1 to 3
  keywords by plan, and records whether you and the grid's leaders are named. Charged to the plan allowance.
- **Profile edit watch**: compares the profile's name, phone, website, address, category and hours with the last
  run, and reads Google's own pending updates (`getGoogleUpdated`) when the profile is connected.
- **Review gating**: every audit scans page text for review requests aimed only at happy customers, rewards for
  reviews, and asks for 5-star reviews (Google policy, FTC 16 CFR 465).
- **Review replies**: unreplied reviews load live from the Business Profile; the owner drafts replies with AI
  ($0.05 per batch from the plan allowance, `AI_VISIBILITY_ANTHROPIC_API_KEY`), edits, and posts each one.
  Without a connection, a pasted review gets a draft to copy.
- **Service-area businesses**: from the profile's `serviceArea`, flags a customer-location-only listing that shows
  a street address, more than 20 service areas, LocalBusiness markup that shows the address the profile hides or
  lists no `areaServed`, and service areas the site never names.
