const tools = `
twitter | open-graph; meta-tags | disavow; robots-txt | 3
social | open-graph; meta-tags | serp-preview | 3
social media | open-graph | redirects | 2
social share | open-graph | word-counter | 3
x card | open-graph | robots-txt; hreflang | 2
x cards | open-graph | | 2
twitter card | open-graph; meta-tags | schema | 3
twitter cards | open-graph; meta-tags | | 3
og | open-graph; meta-tags | indexability-checker; schema; disavow; serp-preview; robots-txt-tester; seo-checklist | 3
og tags | open-graph; meta-tags | utm-builder | 3
og tag | open-graph; meta-tags | | 3
og:image | open-graph | schema | 2
open graph | open-graph; meta-tags | schema | 3
open graph tags | open-graph; meta-tags | | 3
opengraph | open-graph | disavow | 3
open-graph | open-graph | disavow | 3
link preview | open-graph | sitemap-generator | 2
facebook | open-graph | meta-tags | 2
linkedin | open-graph | utm-builder | 2
slack | open-graph | utm-builder | 2
imessage | open-graph | | 2
meta description | meta-tags; serp-preview | hreflang | 3
meta descriptions | meta-tags; serp-preview | | 3
meta tags | meta-tags; open-graph | robots-txt | 3
meta tag | meta-tags | disavow | 3
meta-tags | meta-tags | disavow | 3
metatags | meta-tags | disavow | 3
meta | meta-tags | word-counter | 4
me | meta-tags | | 4
title | meta-tags; serp-preview | disavow | 3
title tag | meta-tags | disavow | 2
title tags | meta-tags | | 2
title length | serp-preview | redirects | 2
serp | serp-preview | disavow | 2
serp snippet | serp-preview | meta-tags | 2
snippet | serp-preview | disavow | 3
snippets | serp-preview; schema | disavow | 3
snippet preview | serp-preview | | 2
google preview | serp-preview | disavow | 2
search result preview | serp-preview | | 2
pixel width | serp-preview | word-counter | 2
json ld | schema; structured-data-validator | disavow | 3
json-ld | schema; structured-data-validator | disavow | 3
jsonld | schema; structured-data-validator | disavow | 3
json | schema; structured-data-validator | robots-txt | 3
structured data | schema; structured-data-validator | utm-builder | 3
schema | schema; structured-data-validator | robots-txt | 3
schema markup | schema; structured-data-validator | | 3
schema.org | schema | disavow | 3
schemaorg | schema | disavow | 3
rich results | schema; structured-data-validator | disavow | 3
rich snippets | schema | serp-preview | 2
validator | structured-data-validator; robots-txt-tester | disavow | 3
validate | structured-data-validator | disavow | 3
validation | structured-data-validator | | 3
generator | meta-tags; schema; robots-txt; open-graph; disavow; redirects | word-counter | 11
generate | meta-tags; schema | word-counter | 11
generators | meta-tags; disavow | | 11
robots | robots-txt; robots-txt-tester | hreflang | 6
robots.txt | robots-txt; robots-txt-tester | hreflang | 4
robotstxt | robots-txt; robots-txt-tester | | 4
robots txt | robots-txt; robots-txt-tester | | 4
robot | robots-txt | | 6
robots tester | robots-txt-tester | | 2
test robots | robots-txt-tester | | 2
tester robots | robots-txt-tester | robots-txt | 2
block ai bots | robots-txt | disavow | 2
disallow | robots-txt; robots-txt-tester | disavow | 3
googlebot | robots-txt-tester | disavow | 2
gptbot | ai-crawler-checker; robots-txt | disavow | 3
claudebot | ai-crawler-checker | | 2
perplexity | ai-crawler-checker | disavow | 2
chatgpt | ai-crawler-checker; llms-txt | disavow | 3
claude | ai-crawler-checker | disavow | 2
gemini | ai-crawler-checker | | 2
ai crawler | ai-crawler-checker; robots-txt | disavow | 4
ai crawlers | ai-crawler-checker; robots-txt | disavow | 4
ai bots | ai-crawler-checker; robots-txt | | 3
llm | llms-txt; ai-crawler-checker | disavow | 3
llms | llms-txt | disavow | 3
llms.txt | llms-txt | robots-txt | 3
llmstxt | llms-txt | | 2
llms txt | llms-txt | | 3
hreflang | hreflang | disavow | 2
international | hreflang | disavow | 2
multilingual | hreflang | disavow | 2
language | hreflang | disavow | 2
languages | hreflang | | 2
localisation | hreflang | | 2
localization | hreflang | | 2
x-default | hreflang | disavow | 2
redirect | redirects; redirect-checker | word-counter | 3
redirects | redirects; redirect-checker | | 3
redirect checker | redirect-checker | redirects | 2
redirect generator | redirects | utm-builder | 2
redirection | redirects; redirect-checker | | 3
redirecting | redirects; redirect-checker | | 3
redirect chain | redirect-checker | | 2
redirect loop | redirect-checker; redirects | utm-builder | 3
301 | redirects; redirect-checker | word-counter | 4
301s | redirects; redirect-checker | word-counter | 4
302 | redirect-checker; redirects | | 3
htaccess | redirects | disavow | 2
.htaccess | redirects | disavow | 2
apache | redirects | disavow | 2
nginx | redirects | | 2
netlify | redirects | | 2
vercel | redirects | | 2
next.js | redirects | | 2
nextjs | redirects | | 2
sitemap | sitemap-generator | word-counter | 3
sitemaps | sitemap-generator | | 3
site map | sitemap-generator | | 3
sitemap.xml | sitemap-generator | | 2
xml sitemap | sitemap-generator | | 2
utm | utm-builder | disavow | 2
utm builder | utm-builder | | 2
utm parameters | utm-builder | | 2
tracking url | utm-builder | | 2
campaign | utm-builder | disavow | 2
campaigns | utm-builder | | 2
analytics | utm-builder | disavow | 2
word count | word-counter | disavow | 2
word counter | word-counter | | 2
wordcount | word-counter | | 2
words | word-counter; keyword-density | | 3
character count | word-counter | | 2
characters | word-counter | | 2
reading time | word-counter | disavow | 2
readability | word-counter | | 2
keyword | keyword-density | disavow | 2
keywords | keyword-density | | 2
keyword density | keyword-density | word-counter | 2
density | keyword-density | disavow | 2
keyword stuffing | keyword-density | | 2
disavow | disavow | redirects | 2
toxic links | disavow | utm-builder | 2
bad backlinks | disavow | | 2
spam links | disavow | | 2
checklist | seo-checklist | disavow | 2
checklists | seo-checklist | | 2
seo checklist | seo-checklist | | 2
status code | http-header-checker; redirect-checker | disavow | 3
status codes | http-header-checker | | 3
http headers | http-header-checker | disavow | 2
header | http-header-checker | disavow | 3
headers | http-header-checker; hreflang | | 3
404 | http-header-checker | disavow | 2
404s | http-header-checker | | 2
x-robots-tag | http-header-checker | disavow | 2
indexability | indexability-checker | disavow | 2
indexing | indexability-checker | disavow | 2
index | indexability-checker | disavow | 2
noindex | indexability-checker | disavow | 2
canonical | indexability-checker; meta-tags | disavow | 3
canonicals | indexability-checker; meta-tags | | 3
canonical tag | indexability-checker | disavow | 3
core web vitals | core-web-vitals | disavow | 2
web vitals | core-web-vitals | | 2
cwv | core-web-vitals | disavow | 2
page speed | core-web-vitals | disavow | 2
pagespeed | core-web-vitals | | 2
site speed | core-web-vitals | | 2
performance | core-web-vitals | disavow | 2
lcp | core-web-vitals | disavow | 2
inp | core-web-vitals | disavow | 2
cls | core-web-vitals | disavow | 2
loading | core-web-vitals | | 2
ads | | core-web-vitals; utm-builder | 0
free word counter | word-counter | disavow | 2
serp tool | serp-preview | disavow | 2
schema generator tool | schema | disavow | 2
meta tags for twitter | meta-tags; open-graph | disavow | 3
zzqq | |  | 0
`;

const integrations = `
ads | google-ads; microsoft-advertising; openai-ads | callrail; highlevel; audit-widget; slack | 4
ad | google-ads; microsoft-advertising; openai-ads | callrail; highlevel | 6
google ads | google-ads | microsoft-advertising | 2
googleads | google-ads | | 2
adwords | google-ads | slack | 2
bing ads | microsoft-advertising | google-ads | 2
microsoft ads | microsoft-advertising | google-ads | 2
microsoft advertising | microsoft-advertising | | 2
ppc | google-ads; microsoft-advertising; openai-ads | github | 4
sem | google-ads | github | 4
paid search | google-ads; microsoft-advertising; openai-ads | github | 4
chatgpt ads | openai-ads | google-ads | 2
openai | openai-ads | slack | 2
leads | callrail; highlevel; audit-widget | slack | 4
lead | highlevel; audit-widget; callrail | | 4
lead generation | audit-widget | | 2
gsc | google-search-console | google-ads | 2
search console | google-search-console; bing-webmaster-tools | jira | 4
searchconsole | google-search-console | | 4
google search console | google-search-console | google-ads | 2
webmaster | bing-webmaster-tools; google-search-console | jira | 3
webmaster tools | bing-webmaster-tools; google-search-console | | 3
ga4 | google-analytics-4 | jira | 8
ga 4 | google-analytics-4 | | 8
ga | google-analytics-4 | jira | 2
google analytics | google-analytics-4 | jira | 2
analytics | google-analytics-4; plausible; matomo; fathom; posthog; umami | jira | 8
bing | bing-webmaster-tools; microsoft-advertising; indexnow | jira | 4
looker | google-sheets-looker-studio | jira | 2
looker studio | google-sheets-looker-studio | | 2
data studio | google-sheets-looker-studio | | 2
google sheets | google-sheets-looker-studio | jira | 2
sheets | google-sheets-looker-studio | | 2
sheet | google-sheets-looker-studio | | 2
spreadsheet | google-sheets-looker-studio | jira | 2
spreadsheets | google-sheets-looker-studio | | 2
csv | google-sheets-looker-studio | | 2
github | github; github-action | gitlab | 3
git | github; gitlab | jira | 5
pull request | github; github-action | jira | 3
pull requests | github | | 3
merge request | gitlab-ci | github | 2
github action | github-action | gitlab | 2
github actions | github-action | | 2
gitlab | gitlab; gitlab-ci | github | 3
gitlab ci | gitlab-ci | | 2
ci | github-action; gitlab-ci | slack | 3
ci/cd | github-action; gitlab-ci | | 3
cicd | github-action; gitlab-ci | | 3
pipeline | github-action; gitlab-ci | | 3
wordpress | wordpress | webflow | 2
word press | wordpress | | 2
wp | wordpress | webflow | 2
cms | wordpress; shopify; webflow; contentful; ghost; hubspot-cms | slack | 17
headless cms | contentful; sanity; strapi; payload; storyblok; datocms | wordpress | 8
headless | contentful; sanity | | 8
shopify | shopify | slack | 2
ecommerce | shopify; bigcommerce; magento | slack | 5
e-commerce | shopify; bigcommerce; magento | | 5
e commerce | shopify; bigcommerce | | 5
online store | shopify; bigcommerce | | 4
adobe | magento | shopify | 2
adobe commerce | magento | | 2
magento | magento | shopify | 2
bigcommerce | bigcommerce | | 2
big commerce | bigcommerce | | 2
webflow | webflow | slack | 2
wix | wix | slack | 2
duda | duda | slack | 2
ghost | ghost | | 2
contentful | contentful | sanity | 2
sanity | sanity | | 2
strapi | strapi | | 2
storyblok | storyblok | | 2
story blok | storyblok | | 2
payload | payload | | 2
dato | datocms | | 2
datocms | datocms | | 2
hubspot | hubspot; hubspot-cms | slack | 3
hub spot | hubspot; hubspot-cms | | 3
crm | hubspot; highlevel | slack | 3
slack | slack | jira | 2
teams | microsoft-teams; linear | discord | 3
ms teams | microsoft-teams | slack | 2
microsoft teams | microsoft-teams | slack | 2
msteams | microsoft-teams | | 2
discord | discord | slack | 2
google chat | google-chat | jira | 2
gchat | google-chat | | 2
chat | slack; discord; google-chat; microsoft-teams | jira | 6
notification | slack; discord | jira | 5
notifications | slack; discord | | 5
alerts | slack; discord; google-chat | github | 8
jira | jira | slack | 2
atlassian | jira; trello | slack | 3
ticket | jira; linear | slack | 10
tickets | jira; linear | | 10
tasks | asana; clickup; hubspot | github | 10
task | asana; clickup | | 10
project management | jira; asana; trello; monday | slack | 10
linear | linear | jira | 2
asana | asana | | 2
clickup | clickup | | 2
click up | clickup | | 2
trello | trello | | 2
monday | monday | | 2
monday.com | monday | | 2
notion | notion | | 2
mcp | mcp | slack | 2
cursor | mcp | slack | 2
codex | mcp | | 2
claude | mcp; google-analytics-4 | slack | 3
claude code | mcp | | 2
windsurf | mcp | | 2
ai agent | mcp; n8n | slack | 3
ai agents | mcp | | 3
developer | mcp; api-webhooks | slack | 3
api | api-webhooks | slack | 2
rest api | api-webhooks | slack | 2
webhooks | api-webhooks; zapier | slack | 4
web hooks | api-webhooks | | 4
webhook | api-webhooks; microsoft-teams | jira | 4
indexnow | indexnow | slack | 2
index now | indexnow | | 2
instant indexing | indexnow | | 2
yandex | indexnow | slack | 2
business profile | google-business-profile | slack | 3
google business | google-business-profile | | 3
gbp | google-business-profile | slack | 2
gmb | google-business-profile | | 2
google my business | google-business-profile | | 3
local seo | google-business-profile | slack | 2
google maps | google-business-profile; bigquery | slack | 3
merchant | google-merchant-center | slack | 2
merchant center | google-merchant-center | | 2
google shopping | google-merchant-center | | 2
product feed | google-merchant-center | | 2
plausible | plausible | matomo | 2
matomo | matomo | | 2
piwik | matomo | | 2
fathom | fathom | | 2
posthog | posthog | | 2
post hog | posthog | | 2
umami | umami | | 2
callrail | callrail | slack | 2
call rail | callrail | | 2
call tracking | callrail | slack | 2
phone | callrail; google-business-profile | slack | 3
clarity | microsoft-clarity | slack | 2
heatmap | microsoft-clarity | slack | 2
heatmaps | microsoft-clarity | | 2
heat map | microsoft-clarity | | 2
rage clicks | microsoft-clarity | | 2
bigquery | bigquery | | 2
big query | bigquery | | 2
sql | bigquery | slack | 2
data warehouse | bigquery | | 2
server logs | server-logs | slack | 2
log files | server-logs | | 2
logs | server-logs | slack | 2
cloudflare | server-logs | | 2
fastly | server-logs | | 2
cloudfront | server-logs | | 2
vercel | vercel; server-logs | slack | 3
netlify | netlify | | 2
deploy | vercel; netlify; github-action | slack | 4
deployment | vercel; netlify | | 3
deployments | vercel; netlify | | 3
gmail | gmail-outlook | slack | 2
outlook | gmail-outlook | | 2
email | gmail-outlook; audit-widget | slack | 3
outreach | gmail-outlook | slack | 2
link building | gmail-outlook | | 2
widget | audit-widget; highlevel | slack | 3
embed | audit-widget | slack | 2
gohighlevel | highlevel | | 2
go high level | highlevel | | 2
high level | highlevel | | 2
chrome | chrome-extension | slack | 2
browser extension | chrome-extension | | 2
extension | chrome-extension | | 2
plugin | chrome-extension; wordpress | slack | 4
add-on | chrome-extension | | 2
google docs | google-docs | github | 2
zapier | zapier | n8n | 2
automation | zapier; n8n | slack | 3
no code | zapier; n8n | | 3
nocode | zapier; n8n | | 3
n8n | n8n | zapier | 2
workflow | n8n; microsoft-teams | jira | 3
send to jira | jira | slack | 2
og | wordpress | callrail | 3
open graph | wordpress; webflow | jira | 3
zzqq | |  | 0
`;

const glossary = `
og | open-graph | search-console; google-search-console; canonical-tag; helpful-content | 2
og tags | open-graph | json-ld | 2
open graph | open-graph | json-ld | 2
opengraph | open-graph | | 2
twitter | open-graph | json-ld | 2
twitter card | open-graph | | 2
x card | open-graph | x-default | 2
social | open-graph | json-ld | 2
social media | open-graph | | 2
link preview | open-graph | | 2
404 | soft-404; http-status-codes; broken-links | lcp | 4
404s | soft-404; http-status-codes; broken-links | lcp | 4
soft 404 | soft-404 | lcp | 2
soft 404s | soft-404 | lcp | 2
soft404 | soft-404 | | 2
301 | http-status-codes; redirect-chain | lcp | 3
301s | http-status-codes; redirect-chain | lcp | 3
302 | http-status-codes | | 2
302s | http-status-codes | | 2
200 | http-status-codes; soft-404 | | 4
500s | http-status-codes | | 3
h1 | h1; heading-hierarchy | lcp | 3
h1s | h1; heading-hierarchy | lcp | 3
h1 tag | h1 | | 2
h2 | heading-hierarchy | lcp | 2
h2s | heading-hierarchy | | 2
heading | h1; heading-hierarchy | lcp | 3
headings | h1; heading-hierarchy | | 3
heading structure | heading-hierarchy | | 2
canonical | canonical-tag | lcp | 3
canonicals | canonical-tag | | 3
canonical tag | canonical-tag | lcp | 2
canonical tags | canonical-tag | | 2
canonicalisation | canonical-tag | | 2
canonicalization | canonical-tag | | 2
rel canonical | canonical-tag | | 2
noindex | noindex; x-robots-tag | lcp | 4
no index | noindex | | 5
no-index | noindex | | 5
robots | robots-txt; x-robots-tag | lcp | 4
robots.txt | robots-txt | lcp | 2
robots txt | robots-txt | | 2
robotstxt | robots-txt | | 2
x robots | x-robots-tag | lcp | 3
x-robots-tag | x-robots-tag | | 3
sitemap | xml-sitemap | lcp | 4
sitemaps | xml-sitemap | | 4
site map | xml-sitemap | | 4
xml sitemap | xml-sitemap | | 2
lastmod | lastmod | lcp | 3
last mod | lastmod | | 3
crawl budget | crawl-budget | lcp | 2
crawl | crawl-budget; robots-txt | cls | 6
crawling | crawl-budget | | 4
indexability | indexability | lcp | 2
indexing | indexability; mobile-first-indexing | lcp | 6
indexation | indexability | | 5
status codes | http-status-codes | lcp | 2
status code | http-status-codes | | 2
redirect | redirect-chain; http-status-codes | lcp | 3
redirects | redirect-chain | | 3
redirection | redirect-chain | | 2
redirect chains | redirect-chain | | 2
url parameters | url-parameters | lcp | 2
parameter | url-parameters | | 2
query string | url-parameters | | 2
faceted | faceted-navigation | lcp | 2
facets | faceted-navigation | | 2
orphan | orphan-page | lcp | 2
orphan pages | orphan-page | | 2
click depth | click-depth | lcp | 2
crawl depth | click-depth | | 2
javascript | javascript-rendering; hydration | lcp | 4
js rendering | javascript-rendering | | 3
rendering | javascript-rendering; server-side-rendering | crawl-budget | 4
render | javascript-rendering; render-blocking | | 4
server side rendering | server-side-rendering | | 3
server-side | server-side-rendering | | 4
ssr | server-side-rendering | lcp | 2
hydration | hydration | | 2
hydrate | hydration | | 2
title tag | title-tag | lcp | 4
title tags | title-tag | | 4
titletag | title-tag | | 2
page title | title-tag | | 2
meta title | title-tag | | 4
meta description | meta-description | lcp | 3
meta descriptions | meta-description | | 3
description meta | meta-description | | 3
serp snippet | title-tag; meta-description | lcp | 3
alt text | alt-text | lcp | 2
alt tags | alt-text | | 2
alt tag | alt-text | | 2
image alt | alt-text | | 2
duplicate content | duplicate-content | lcp | 3
duplicated | duplicate-content | | 3
thin content | thin-content | lcp | 2
doorway pages | thin-content | | 2
cannibalisation | keyword-cannibalization | lcp | 2
cannibalization | keyword-cannibalization | | 2
keyword cannibalization | keyword-cannibalization | | 2
search intent | search-intent | lcp | 2
user intent | search-intent | | 2
helpful content | helpful-content | lcp | 2
eeat | e-e-a-t | lcp | 2
e-e-a-t | e-e-a-t | | 2
eat | e-e-a-t | | 2
core web vitals | core-web-vitals; lcp; inp; cls | soft-404 | 5
cwv | core-web-vitals | | 2
web vitals | core-web-vitals | | 5
lcp | lcp; core-web-vitals | cls | 3
largest contentful paint | lcp | cls | 2
inp | inp; core-web-vitals | cls | 3
interaction | inp | | 2
fid | inp | lcp | 2
cls | cls; core-web-vitals | lcp | 3
layout shift | cls | lcp | 2
layout shifts | cls | | 2
ttfb | ttfb | lcp | 2
time to first byte | ttfb | | 2
render blocking | render-blocking | lcp | 2
renderblocking | render-blocking | | 2
page speed | core-web-vitals; lcp; render-blocking | soft-404 | 5
crux | crux | lcp | 2
chrome ux report | crux | | 2
image optimisation | image-optimization | lcp | 2
image optimization | image-optimization | | 2
optimise images | image-optimization | | 2
webp | image-optimization | | 2
avif | image-optimization | | 2
structured data | structured-data; json-ld | lcp | 6
schema | structured-data; json-ld; local-business-schema | lcp | 5
schema markup | structured-data; json-ld | | 4
json ld | json-ld; structured-data | lcp | 3
json-ld | json-ld | | 3
jsonld | json-ld | | 3
rich results | rich-results | lcp | 2
rich snippets | rich-results | | 2
breadcrumb | breadcrumbs | lcp | 3
breadcrumbs | breadcrumbs | | 3
bread crumbs | breadcrumbs | | 3
author schema | author-schema | lcp | 3
byline | author-schema | | 2
entity | entity | lcp | 2
entities | entity | | 2
knowledge graph | entity | | 2
internal link | internal-links | lcp | 3
internal linking | internal-links | | 2
anchor text | anchor-text | lcp | 2
anchor texts | anchor-text | | 2
backlink | backlinks; link-gap | lcp | 3
backlinks | backlinks | | 3
back links | backlinks | | 3
inbound links | backlinks | | 2
referring domain | referring-domains | lcp | 2
link gap | link-gap | lcp | 2
nofollow | nofollow | lcp | 3
no follow | nofollow | | 3
sponsored | nofollow | | 2
ugc | nofollow | | 2
disavow | disavow | lcp | 2
disavowing | disavow | | 2
broken link | broken-links | lcp | 2
broken links | broken-links | | 2
dead links | broken-links | | 2
hreflang | hreflang; x-default | lcp | 3
href lang | hreflang | | 3
multilingual | hreflang | | 2
x default | x-default | lcp | 2
xdefault | x-default | | 2
ai overview | ai-overviews | lcp | 2
ai overviews | ai-overviews | | 2
ai mode | ai-overviews | | 2
sge | ai-overviews | | 2
geo | generative-engine-optimization | lcp | 2
generative engine optimisation | generative-engine-optimization | | 2
generative engine optimization | generative-engine-optimization | | 2
aeo | generative-engine-optimization | | 2
answer engine | generative-engine-optimization | | 2
ai seo | generative-engine-optimization | | 2
ai crawlers | ai-crawlers | lcp | 2
gptbot | ai-crawlers | lcp | 2
claudebot | ai-crawlers | | 2
llms.txt | llms-txt | lcp | 2
llmstxt | llms-txt | | 2
llm | llms-txt; ai-crawlers | lcp | 4
share of voice | share-of-voice | lcp | 2
passage ranking | passage-ranking | lcp | 2
ctr | ctr | lcp | 2
click through rate | ctr | | 2
clickthrough | ctr | | 2
impressions | impressions | lcp | 3
impression | impressions; ctr | | 3
striking distance | striking-distance | lcp | 2
search console | search-console; impressions | lcp | 4
gsc | search-console | lcp | 2
nap | nap | lcp | 2
local business | local-business-schema | lcp | 2
localbusiness | local-business-schema | | 2
local seo | nap; local-business-schema | lcp | 3
mobile first | mobile-first-indexing | lcp | 2
mobile-first indexing | mobile-first-indexing | | 2
https | https | lcp | 3
ssl | https | lcp | 2
tls | https | | 2
indexnow | indexnow | lcp | 2
index now | indexnow | | 2
ads | | nap; entity | 2
security | https | lcp | 2
zzqq | |  | 0
thin | thin-content | entity | 2
alt | alt-text | hreflang | 2
`;

const checks = `
404 | soft 404; Broken internal links | Missing H1 | 11
404s | soft 404; The 404 page | Missing H1 | 11
soft 404 | soft 404 | Missing H1 | 2
soft 404s | soft 404 | Missing H1 | 2
broken link | Broken internal links; Broken external links | Missing H1 | 9
broken links | Broken internal links; Broken external links | | 9
broken images | Broken images | Broken internal links | 2
dead links | Broken internal links | | 11
h1 | Missing H1; Multiple H1s; H1 headings are too long | Broken images | 14
h1s | Missing H1; Multiple H1s | Broken images | 14
multiple h1 | Multiple H1s | Missing H1 | 2
missing h1 | Missing H1 | Multiple H1s | 2
missing meta description | Missing meta description | Missing H1 | 2
meta description | Missing meta description; Meta description needs tightening | Missing H1 | 4
meta descriptions | Duplicate meta descriptions | | 4
description meta | Missing meta description | | 4
serp snippet | Missing meta description; Long title | Broken images | 8
title | Generic title; Long title | Broken images | 15
titles | Generic title; Long title | | 15
title tag | Duplicate title tags | Broken images | 3
long title | Long title | Missing H1 | 2
long titles | Long title | | 2
generic title | Generic title | | 2
duplicate titles | Duplicate title tags | | 2
duplicate | Duplicate title tags; Duplicate meta descriptions | Broken images | 22
duplication | Duplicate title tags | | 22
og | Canonical and og:url disagree; Social share image incomplete | Missing H1; Broken images; Wordpress; Google | 4
open graph | Social share image incomplete | Missing H1 | 4
opengraph | Social share image incomplete | | 4
twitter | Social share image incomplete | Missing H1 | 4
social | Social share image incomplete | Missing H1 | 4
social share | Social share image incomplete; Social share image is not loadable | | 3
x card | Social share image incomplete | Missing H1 | 4
alt | Images missing alt attributes; Image alt text is too long | Missing H1 | 11
alt text | Images missing alt attributes; Image alt text is too long | | 11
alt tags | Images missing alt attributes | | 11
image alt | Images missing alt attributes | | 11
missing alt | Images missing alt attributes | Image alt text is too long | 2
alternative text | must have alternative text | | 8
image | Broken images | Missing H1 | 33
images | Broken images; Images missing alt attributes | | 33
file name | Image file names | | 2
filenames | Image file names | | 2
canonical | Canonical and og:url disagree | Missing H1 | 15
canonicals | Canonical and og:url disagree | | 15
noindex | Noindex found; Noindex in raw HTML | Missing H1 | 10
indexing | can be indexed | Missing H1 | 17
indexed | can be indexed | | 17
redirect | redirect | Missing H1 | 14
redirects | redirect | | 14
redirection | redirect | | 14
301 | redirect | | 14
robots.txt | robots.txt | Missing H1 | 17
robotstxt | robots.txt | | 17
robots txt | robots.txt | | 17
sitemap | sitemap | Missing H1 | 24
sitemaps | sitemap | | 24
site map | sitemap | | 24
hreflang | hreflang | Missing H1 | 17
schema | LocalBusiness schema is missing; Ecommerce product pages are missing Product schema | Missing H1 | 16
schema markup | Product schema | | 16
product schema | Ecommerce product pages are missing Product schema | Missing H1 | 3
breadcrumb | BreadcrumbList schema | Missing H1 | 2
breadcrumblist | BreadcrumbList schema | | 2
structured data | Structured data JSON is invalid; Structured data is over-escaped | Missing H1 | 8
json ld | Structured data JSON is invalid; in JSON-LD and microdata | Missing H1 | 16
json-ld | in JSON-LD and microdata | | 16
jsonld | in JSON-LD and microdata | | 16
rich results | Structured data for rich results | Missing H1 | 16
microdata | in JSON-LD and microdata | Missing H1 | 2
entity | entity schema | Missing H1 | 4
local business | LocalBusiness schema is missing | Missing H1 | 4
localbusiness | LocalBusiness schema is missing | | 4
https | Page is not served over HTTPS; Non-HTTPS resources | Missing H1 | 4
non https | Non-HTTPS resources | | 2
nonhttps | Non-HTTPS resources | | 2
ssl | Page is not served over HTTPS | Missing H1 | 5
security | Page is not served over HTTPS | Missing H1 | 11
mixed content | Non-HTTPS resources | | 2
lcp | Lazy-loaded hero image | Missing H1 | 2
largest contentful paint | Lazy-loaded hero image | | 2
page speed | Slow rendered load; Lazy-loaded hero image | Missing H1 | 9
speed | Slow rendered load | Missing H1 | 9
slow | Slow rendered load; Slow resource requests | Missing H1 | 6
slowing | Shopify apps are slowing | Missing H1 | 6
performance | Slow rendered load | Missing H1 | 9
lazy loading | Lazy-loaded hero image | | 3
lazy load | Lazy-loaded hero image; Lazy-loaded images | | 3
lazyload | Lazy-loaded hero image | | 3
shopify | Shopify apps are slowing | Missing H1 | 3
wordpress | WordPress plugin | Missing H1 | 5
word press | WordPress plugin | | 5
plugins | WordPress plugin | | 4
ecommerce | Ecommerce product pages | Missing H1 | 4
e-commerce | Ecommerce product pages | | 4
accessibility | must have alternative text | Missing H1 | 100
iframe | Iframe without a title | Missing H1 | 3
frames | Frames must have a unique title | | 4
landmark | Landmarks should have a unique role | | 12
landmarks | Landmarks should have a unique role | | 12
aria | ARIA attributes must be used | | 29
aria attribute | ARIA attributes must be used | | 9
wcag | WCAG | Missing H1 | 17
audio | elements must have a captions track | | 3
video | elements must have captions | | 12
videos | elements must have captions | | 12
caption | captions | | 4
captions | captions | | 4
blink | <blink> elements are deprecated | | 2
<blink> | <blink> elements are deprecated | | 2
marquee | <marquee> elements | | 2
deprecation | elements are deprecated | | 4
lang attribute | lang attribute | | 4
button | button | | 14
buttons | button | | 14
label | label | | 10
labels | label | | 10
contrast | contrast | | 2
color contrast | contrast minimum | | 2
colour contrast | contrast minimum | | 2
viewport | Viewport meta tag missing | Missing H1 | 3
mobile | Viewport; Mobile visitors | | 5
poppy.json | poppy.json | Missing H1 | 2
poppy json | poppy.json | | 2
agent | Personal agents | Missing H1 | 22
agents | Personal agents | | 21
ai crawlers | AI crawlers get the title | Missing H1 | 9
ai answer | AI Answer Readiness | | 38
ai answers | AI Answer Readiness | | 38
pricing | pricing page has no Offer schema | Missing H1 | 16
offer schema | Offer schema | | 2
privacy | | Missing H1 | 4
do not sell | No Do Not Sell | Missing H1 | 2
cookie | cookie | Missing H1 | 9
cookies | cookie | | 9
clickbait | clickbait wording | Missing H1 | 2
year | newer year | Missing H1 | 6
outdated year | Outdated year in title | | 2
javascript title | Title changed by JavaScript | | 2
title javascript | Title changed by JavaScript | | 2
backlinks | Backlinks point at broken | Missing H1 | 3
back links | Backlinks point at broken | | 4
external links | Broken external links | Broken internal links | 3
internal links | Broken internal links | Broken external links | 10
internal urls | Internal URLs are hard | | 3
url | Internal URLs are hard | | 30
urls | Internal URLs are hard | | 30
base tag | The <base> tag | | 2
<base> | The <base> tag | | 3
amp | AMP versions | Missing H1 | 2
bimi | BIMI record | Missing H1 | 3
svg | BIMI record; <svg> elements | | 3
logo | BIMI record | | 8
events | Several events share one page | | 5
tool name | Two agent tools share a name | | 29
open-graph | Social share image incomplete | | 4
readability | | Broken images | 0
google | retired | Missing H1 | 71
retiring | retired | | 2
escaped | over-escaped | | 2
invalid json | Structured data JSON is invalid | | 2
opportunities | Structured data opportunity | | 3
opportunity | Structured data opportunity | | 3
merchant listing | merchant listing details | | 2
search pages | can be indexed | | 15
unknown url | Unknown URLs return 200 | | 2
zzqq | |  | 0
orphan | Low-inbound pages; have no internal links | | 3
orphan pages | Low-inbound pages | | 3
word count | Thin rendered content | | 2
forms | Forms send data | | 8
`;

const docs = `
cancellation | billing | crawler | 2
cancel | billing | | 10
canceling | billing | | 2
cancelling | billing | | 3
cancelled | billing | | 6
cancel subscription | billing | | 3
cancel plan | billing | | 9
cancel my plan | billing | | 9
pause | billing | | 10
pause plan | billing | | 9
unsubscribe | billing | | 4
invoicing | billing | | 2
invoice | billing | | 3
invoices | billing | | 3
receipt | billing | | 3
receipts | billing | | 3
billing | billing | crawler | 15
payment | billing; refunds | | 8
payments | billing; refunds | | 8
card | billing | | 11
update card | billing | | 4
upgrade | billing | | 5
downgrade | billing | | 2
switch plans | billing | | 5
plan | plans; billing | | 33
plans | plans; billing | | 33
pricing | plans | | 4
price | plans | | 6
prices | plans | | 6
cost | plans | | 9
subscription | billing; plans | | 3
refund | refunds | keyboard-shortcuts | 5
refunds | refunds | | 5
refunding | refunds | | 2
money back | refunds | | 2
chargeback | refunds | | 2
referral | referrals | n8n | 4
referrals | referrals | | 4
discount | referrals | | 3
coupon | referrals | | 3
affiliate | referrals | | 2
delete account | delete-account | | 8
deleting account | delete-account | | 3
close account | delete-account | | 3
export data | delete-account | | 15
gdpr | delete-account | | 2
sign in | sign-in | | 15
signin | sign-in | | 11
sign-in | sign-in | | 15
signing in | sign-in | | 9
login | sign-in | | 3
log in | sign-in | | 8
password | sign-in | | 5
passkey | sign-in | | 3
passkeys | sign-in | | 3
magic link | sign-in | | 2
2fa | sign-in | | 3
reset password | sign-in | | 2
forgot password | sign-in | | 2
two factor | sign-in | | 3
how do i cancel | billing | | 10
cancel my subscription | billing | | 3
get refund | refunds | | 5
get a refund | refunds | | 5
sso | company-sso | | 4
single sign on | company-sso | | 3
saml | company-sso | | 2
okta | company-sso | | 2
google workspace | company-sso | | 23
verify | verify-site | | 10
verification | verify-site | | 4
verifying | verify-site | | 3
ownership | verify-site | | 3
dns txt | verify-site | | 4
dns record | verify-site | | 4
first audit | first-audit | | 29
audit first | first-audit | | 29
getting started | first-audit | | 21
run audit | first-audit | | 32
firewall | crawler | | 2
cloudflare | crawler | | 4
bot protection | crawler | | 2
user agent | crawler | | 4
useragent | crawler | | 2
403 | crawler | | 3
blocked | crawler | | 4
bulk | add-sites-in-bulk | | 10
upload csv | add-sites-in-bulk | | 4
many sites | add-sites-in-bulk | | 20
report | read-report | | 66
reports | read-report | | 66
score | read-report | | 16
scoring | read-report | | 4
scores | read-report | | 16
retention | report-history | | 2
compare reports | report-history | | 12
comparing reports | report-history | | 3
comparison | report-history | | 6
share report | share-report | | 28
sharing reports | share-report | | 3
pdf | share-report; agency-white-label | | 8
pdfs | share-report | | 8
download pdf | share-report | | 5
export csv | share-report | | 11
excel | excel-export | | 3
xlsx | excel-export | | 2
fix files | fix-files | | 14
download fixes | fix-files | | 14
checklist | fix-files | | 3
github | github-pull-requests | | 11
pull request | github-pull-requests | | 8
pull requests | github-pull-requests | | 8
cms | cms-fixes | | 12
wordpress | cms-fixes | | 9
rerun | repair-queue | | 17
rerunning | repair-queue | | 3
repair | repair-queue | | 16
shortcuts | keyboard-shortcuts | | 2
shortcut | keyboard-shortcuts | | 2
keyboard | keyboard-shortcuts | | 2
cmd+k | keyboard-shortcuts | | 2
search console | google-search-console; search-console-numbers | | 24
searchconsole | google-search-console | | 24
gsc | google-search-console | | 4
ga4 | google-search-console; search-console-numbers | | 6
google analytics | google-search-console | | 16
numbers differ | search-console-numbers | | 3
numbers differing | search-console-numbers | | 2
bing webmaster | bing-webmaster-tools | | 9
google ads | ads-accounts | | 9
microsoft advertising | ads-accounts | | 5
ppc | ads-accounts | | 3
adwords | ads-accounts | | 2
competitor ads | competitor-ads | | 8
competitors ads | competitor-ads | | 8
monitoring | monitoring-and-alerts | | 11
monitor | monitoring-and-alerts | | 3
alerts | monitoring-and-alerts | | 17
uptime | monitoring-and-alerts | | 11
weekly checks | monitoring-and-alerts | | 22
chrome extension | chrome-extension | | 2
ai visibility | ai-visibility | | 16
ai answers | ai-visibility | | 16
brand mentions | ai-visibility | | 2
ai mode | ai-search-history | | 9
content brief | content-briefs | | 5
content briefs | content-briefs | | 5
content grade | content-inventory | | 5
rank tracking | rank-tracking | | 12
ranking | rank-tracking | | 26
rankings | rank-tracking | | 26
backlinks | backlinks | | 18
back links | backlinks | | 29
link opportunities | backlinks | | 8
keyword research | keyword-research | | 11
keyword ideas | keyword-research | | 3
post stack | post-stack | | 2
amazon | amazon-search | refunds | 4
maps | maps-rankings | | 14
google maps | maps-rankings | | 10
business profile | business-profile | | 12
holiday hours | business-profile | | 2
reviews | get-reviews | | 16
review | get-reviews | | 16
tripadvisor | get-reviews | | 3
trustpilot | get-reviews | | 3
white label | agency-white-label | | 14
whitelabel | agency-white-label | | 14
white-label | agency-white-label | | 14
branding | agency-white-label | | 9
logo | agency-white-label | | 2
report domain | report-domains | | 27
subdomain | report-domains | | 3
audit widget | audit-widget | | 9
lead capture | audit-widget | | 4
embed | audit-widget | | 3
client reporting | client-reporting | | 6
clients | win-clients; client-reporting | | 28
win clients | win-clients | | 5
proposal | win-clients | | 4
proposals | win-clients | | 4
teammates | teammates | | 11
team members | teammates | | 2
invite | teammates | | 9
inviting | teammates | | 3
install app | install-app | | 8
installing | install-app | | 3
push alerts | install-app | | 3
pwa | install-app | | 2
bigquery | bigquery-export | | 5
big query | bigquery-export | | 5
callrail | callrail | | 3
call rail | callrail | | 3
clarity | microsoft-clarity | | 3
plausible | privacy-analytics | | 3
matomo | privacy-analytics | | 3
posthog | privacy-analytics | | 3
vercel | deploy-hooks | | 4
netlify | deploy-hooks | | 3
deployment | deploy-hooks | | 2
deploys | deploy-hooks | | 4
hubspot | send-to-trackers | | 3
trello | send-to-trackers | | 2
clickup | send-to-trackers | | 3
notion | send-to-trackers | | 3
migration | site-migration | | 3
migrating | site-migration | | 2
redirect map | site-migration | | 3
key page | key-page-watch | | 23
ip allowlist | ip-allowlist | | 5
ip allow list | ip-allowlist | | 5
vpn | ip-allowlist | | 3
templates | meta-templates | | 8
meta templates | meta-templates | | 4
indexnow | index-now | | 3
index now | index-now | | 3
n8n | n8n | | 4
api | api-keys | | 35
api key | api-keys | | 22
apikey | api-keys | | 22
api keys | api-keys | | 22
token | api-keys | | 12
webhook | webhooks | | 16
webhooks | webhooks | | 16
web hooks | webhooks | | 16
mcp | mcp | | 22
cursor | mcp | | 6
codex | mcp | | 6
404 | | referrals | 4
zzqq | |  | 0
core web vitals | read-report | | 2
web vitals | read-report | | 2
`;

const api = `
auth | start; errors | | 3
authentication | start | | 2
authorization | start | | 2
api key | start | | 2
bearer | start | | 2
token | start | | 2
base url | start | | 2
sdk | start | | 2
401 | errors | | 2
403 | errors | | 2
429 | errors | | 2
rate limit | errors | | 2
rate limits | errors | | 2
unauthorized | errors | | 2
start here | start | | 2
common errors | errors | | 2
pdf | createClientLink; listClientLinks; revokeClientLink | | 5
pdfs | createClientLink | | 5
wordpress | getCmsFixes | | 4
word press | getCmsFixes | | 4
shopify | getCmsFixes | | 2
webflow | getCmsFixes | | 3
cms | getCmsFixes; applyCmsFixes | | 9
apply cms | applyCmsFixes | | 2
rollback | rollbackCmsFix | | 2
client link | createClientLink | | 5
white label | createClientLink | | 2
revoke | revokeClientLink | | 5
usage | getUsage | | 2
redirect | setRedirect; previewRedirect | | 5
redirects | setRedirect | | 5
power links | getPowerLinks | | 2
content brief | listContentBriefs | | 9
post stack | createPostStack | | 8
link profile | getLinkProfile | | 2
seo.get_usage | getUsage | | 2
getUsage | getUsage | | 2
createClientLink | createClientLink | | 2
post | |  | 96
audit | |  | 114
csv | |  | 3
zzqq | |  | 0
`;

export const TABLES = { tools, integrations, glossary, checks, docs, api };
