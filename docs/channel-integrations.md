# GitLab, YouTube, Pinterest, Etsy and Amazon

## GitLab: issues, fix merge requests and a CI SEO gate

- **Issue push.** "Send to your team" has a GitLab option: a personal or project access token with the `api` scope,
  the project (`group/project` or its ID) and, for self-managed GitLab, its https address. Tokens are sealed with
  secret-box. Self-managed hosts are refused when the name or its DNS answers are private (shared/url-safety.js),
  and redirects are not followed.
- **Fix merge requests.** With the Fix Pack unlocked and GitLab connected, the fix files panel opens a merge request
  from the same plan as GitHub pull requests (`planFixPullRequest`, `shared/fix-apply/repo-templates.js`), committed
  in one Commits API call. 20 a day per owner.
- **CI gate.** `integrations/gitlab-ci/seo-check.gitlab-ci.yml` runs the GitHub Action's script
  (see [github-action.md](github-action.md)) on merge request pipelines: `POST /v1/page-check` for preview and
  production, fails on new problems at `SEOFIXKIT_FAIL_ON`, keeps the JSON as an artifact and can post a note.
- **Optional GitLab.com sign-in:** `GITLAB_CLIENT_ID` and `GITLAB_CLIENT_SECRET` from a GitLab.com application
  (redirect `https://seofixkit.com/api/connect/gitlab/callback`, scope `api`, confidential).

## YouTube

- Broken embeds are found by the audit's oEmbed probe ("Embedded YouTube videos no longer play"). When
  `YOUTUBE_API_KEY` is set, embedded video IDs (up to 50) are also read with the Data API `videos.list`
  (`status.embeddable`, `privacyStatus`, `uploadStatus`) into `report.youtubeEmbeds` for the YouTube panel. It adds
  no second finding.
- "Add YouTube" on the Google connection asks only for `youtube.readonly` and `yt-analytics.readonly`, with
  `include_granted_scopes`, so existing connections are untouched until the owner opts in. The report panel lists
  uploads embedded nowhere, embedded videos whose description doesn't link to the site, and the top YouTube search
  terms per video (`insightTrafficSourceDetail`, `YT_SEARCH`, last 90 days).

## Pinterest

- Audit finding when a site that links to Pinterest has no `p:domain_verify` meta tag and no
  `pinterest-site-verification` TXT record.
- With `PINTEREST_APP_ID` and `PINTEREST_APP_SECRET`, the panel connects Pinterest and maps the top 50 Pins
  (90 days) to site pages with saves and outbound clicks.

## Etsy

`ETSY_KEYSTRING` and `ETSY_SHARED_SECRET` (the `x-api-key` header is `keystring:secret`). OAuth PKCE with
`listings_r shops_r`. Scores up to 100 active listings: title length and front-loading, 13 tags, one-word and
duplicate tags, attributes (first 30 listings), photos and video. No AI rewrites yet.

## Amazon

`AMAZON_SPAPI_CLIENT_ID`, `AMAZON_SPAPI_CLIENT_SECRET`, `AMAZON_SPAPI_APP_ID` (set `AMAZON_SPAPI_DRAFT=1` while the
app is in draft). Website authorization workflow, then Login with Amazon tokens only (no SigV4 since October 2023).
Listings Items `searchListingsItems` with `summaries,issues`: title length, banned characters, words used more than
twice, promotional wording, and Amazon's own issues including suppression.
