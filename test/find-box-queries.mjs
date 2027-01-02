const tools = `
twitter | open-graph; meta-tags | disavow; robots-txt
social | open-graph; meta-tags | serp-preview
social media | open-graph | redirects
social share | open-graph | word-counter
x card | open-graph | robots-txt; hreflang
x cards | open-graph
twitter card | open-graph; meta-tags | schema
twitter cards | open-graph; meta-tags
og | open-graph; meta-tags | indexability-checker; schema; disavow; serp-preview; robots-txt-tester; seo-checklist
og tags | open-graph; meta-tags | utm-builder
og tag | open-graph; meta-tags
og:image | open-graph | schema
open graph | open-graph; meta-tags | schema
open graph tags | open-graph; meta-tags
opengraph | open-graph | disavow
open-graph | open-graph | disavow
link preview | open-graph | sitemap-generator
facebook | open-graph | meta-tags
linkedin | open-graph | utm-builder
slack | open-graph | utm-builder
imessage | open-graph
meta description | meta-tags; serp-preview | hreflang
meta descriptions | meta-tags; serp-preview
meta tags | meta-tags; open-graph | robots-txt
meta tag | meta-tags | disavow
meta-tags | meta-tags | disavow
metatags | meta-tags | disavow
meta | meta-tags | word-counter
me | meta-tags
title | meta-tags; serp-preview | disavow
title tag | meta-tags | disavow
title tags | meta-tags
title length | serp-preview | redirects
serp | serp-preview | disavow
serp snippet | serp-preview | meta-tags
snippet | serp-preview | disavow
snippets | serp-preview; schema | disavow
snippet preview | serp-preview
google preview | serp-preview | disavow
search result preview | serp-preview
pixel width | serp-preview | word-counter
json ld | schema; structured-data-validator | disavow
json-ld | schema; structured-data-validator | disavow
jsonld | schema; structured-data-validator | disavow
json | schema; structured-data-validator | robots-txt
structured data | schema; structured-data-validator | utm-builder
schema | schema; structured-data-validator | robots-txt
schema markup | schema; structured-data-validator
schema.org | schema | disavow
schemaorg | schema | disavow
rich results | schema; structured-data-validator | disavow
rich snippets | schema | serp-preview
validator | structured-data-validator; robots-txt-tester | disavow
validate | structured-data-validator | disavow
validation | structured-data-validator |
generator | meta-tags; schema; robots-txt; open-graph; disavow; redirects | word-counter
generate | meta-tags; schema | word-counter
generators | meta-tags; disavow
robots | robots-txt; robots-txt-tester | hreflang
robots.txt | robots-txt; robots-txt-tester | hreflang
robotstxt | robots-txt; robots-txt-tester
robots txt | robots-txt; robots-txt-tester
robot | robots-txt
robots tester | robots-txt-tester
test robots | robots-txt-tester
tester robots | robots-txt-tester | robots-txt
block ai bots | robots-txt | disavow
disallow | robots-txt; robots-txt-tester | disavow
googlebot | robots-txt-tester | disavow
gptbot | ai-crawler-checker; robots-txt | disavow
claudebot | ai-crawler-checker
perplexity | ai-crawler-checker | disavow
chatgpt | ai-crawler-checker; llms-txt | disavow
claude | ai-crawler-checker | disavow
gemini | ai-crawler-checker
ai crawler | ai-crawler-checker; robots-txt | disavow
ai crawlers | ai-crawler-checker; robots-txt | disavow
ai bots | ai-crawler-checker; robots-txt
llm | llms-txt; ai-crawler-checker | disavow
llms | llms-txt | disavow
llms.txt | llms-txt | robots-txt
llmstxt | llms-txt
llms txt | llms-txt
hreflang | hreflang | disavow
international | hreflang | disavow
multilingual | hreflang | disavow
language | hreflang | disavow
languages | hreflang
localisation | hreflang
localization | hreflang
x-default | hreflang | disavow
redirect | redirects; redirect-checker | word-counter
redirects | redirects; redirect-checker
redirect checker | redirect-checker | redirects
redirect generator | redirects | utm-builder
redirection | redirects; redirect-checker
redirecting | redirects; redirect-checker
redirect chain | redirect-checker
redirect loop | redirect-checker; redirects | utm-builder
301 | redirects; redirect-checker | word-counter
301s | redirects; redirect-checker | word-counter
302 | redirect-checker; redirects
htaccess | redirects | disavow
.htaccess | redirects | disavow
apache | redirects | disavow
nginx | redirects
netlify | redirects
vercel | redirects
next.js | redirects
nextjs | redirects
sitemap | sitemap-generator | word-counter
sitemaps | sitemap-generator
site map | sitemap-generator
sitemap.xml | sitemap-generator
xml sitemap | sitemap-generator
utm | utm-builder | disavow
utm builder | utm-builder
utm parameters | utm-builder
tracking url | utm-builder
campaign | utm-builder | disavow
campaigns | utm-builder
analytics | utm-builder | disavow
word count | word-counter | disavow
word counter | word-counter
wordcount | word-counter
words | word-counter; keyword-density
character count | word-counter
characters | word-counter
reading time | word-counter | disavow
readability | word-counter
keyword | keyword-density | disavow
keywords | keyword-density
keyword density | keyword-density | word-counter
density | keyword-density | disavow
keyword stuffing | keyword-density
disavow | disavow | redirects
toxic links | disavow | utm-builder
bad backlinks | disavow
spam links | disavow
checklist | seo-checklist | disavow
checklists | seo-checklist
seo checklist | seo-checklist
status code | http-header-checker; redirect-checker | disavow
status codes | http-header-checker
http headers | http-header-checker | disavow
header | http-header-checker | disavow
headers | http-header-checker; hreflang
404 | http-header-checker | disavow
404s | http-header-checker
x-robots-tag | http-header-checker | disavow
indexability | indexability-checker | disavow
indexing | indexability-checker | disavow
index | indexability-checker | disavow
noindex | indexability-checker | disavow
canonical | indexability-checker; meta-tags | disavow
canonicals | indexability-checker; meta-tags
canonical tag | indexability-checker | disavow
core web vitals | core-web-vitals | disavow
web vitals | core-web-vitals
cwv | core-web-vitals | disavow
page speed | core-web-vitals | disavow
pagespeed | core-web-vitals
site speed | core-web-vitals
performance | core-web-vitals | disavow
lcp | core-web-vitals | disavow
inp | core-web-vitals | disavow
cls | core-web-vitals | disavow
loading | core-web-vitals
ads | | core-web-vitals; utm-builder
free word counter | word-counter | disavow
serp tool | serp-preview | disavow
schema generator tool | schema | disavow
meta tags for twitter | meta-tags; open-graph | disavow
zzqq
`;

const integrations = `
ads | google-ads; microsoft-advertising; openai-ads | callrail; highlevel; audit-widget; slack
ad | google-ads; microsoft-advertising; openai-ads | callrail; highlevel
google ads | google-ads | microsoft-advertising
googleads | google-ads
adwords | google-ads | slack
bing ads | microsoft-advertising | google-ads
microsoft ads | microsoft-advertising | google-ads
microsoft advertising | microsoft-advertising
ppc | google-ads; microsoft-advertising; openai-ads | github
sem | google-ads | github
paid search | google-ads; microsoft-advertising; openai-ads | github
chatgpt ads | openai-ads | google-ads
openai | openai-ads | slack
leads | callrail; highlevel; audit-widget | slack
lead | highlevel; audit-widget; callrail
lead generation | audit-widget
gsc | google-search-console | google-ads
search console | google-search-console; bing-webmaster-tools | jira
searchconsole | google-search-console
google search console | google-search-console | google-ads
webmaster | bing-webmaster-tools; google-search-console | jira
webmaster tools | bing-webmaster-tools; google-search-console
ga4 | google-analytics-4 | jira
ga 4 | google-analytics-4
ga | google-analytics-4 | jira
google analytics | google-analytics-4 | jira
analytics | google-analytics-4; plausible; matomo; fathom; posthog; umami | jira
bing | bing-webmaster-tools; microsoft-advertising; indexnow | jira
looker | google-sheets-looker-studio | jira
looker studio | google-sheets-looker-studio
data studio | google-sheets-looker-studio
google sheets | google-sheets-looker-studio | jira
sheets | google-sheets-looker-studio
sheet | google-sheets-looker-studio
spreadsheet | google-sheets-looker-studio | jira
spreadsheets | google-sheets-looker-studio
csv | google-sheets-looker-studio
github | github; github-action | gitlab
git | github; gitlab | jira
pull request | github; github-action | jira
pull requests | github
merge request | gitlab-ci | github
github action | github-action | gitlab
github actions | github-action
gitlab | gitlab; gitlab-ci | github
gitlab ci | gitlab-ci
ci | github-action; gitlab-ci | slack
ci/cd | github-action; gitlab-ci
cicd | github-action; gitlab-ci
pipeline | github-action; gitlab-ci
wordpress | wordpress | webflow
word press | wordpress
wp | wordpress | webflow
cms | wordpress; shopify; webflow; contentful; ghost; hubspot-cms | slack
headless cms | contentful; sanity; strapi; payload; storyblok; datocms | wordpress
headless | contentful; sanity
shopify | shopify | slack
ecommerce | shopify; bigcommerce; magento | slack
e-commerce | shopify; bigcommerce; magento
e commerce | shopify; bigcommerce
online store | shopify; bigcommerce
adobe | magento | shopify
adobe commerce | magento
magento | magento | shopify
bigcommerce | bigcommerce
big commerce | bigcommerce
webflow | webflow | slack
wix | wix | slack
duda | duda | slack
ghost | ghost
contentful | contentful | sanity
sanity | sanity
strapi | strapi
storyblok | storyblok
story blok | storyblok
payload | payload
dato | datocms
datocms | datocms
hubspot | hubspot; hubspot-cms | slack
hub spot | hubspot; hubspot-cms
crm | hubspot; highlevel | slack
slack | slack | jira
teams | microsoft-teams; linear | discord
ms teams | microsoft-teams | slack
microsoft teams | microsoft-teams | slack
msteams | microsoft-teams
discord | discord | slack
google chat | google-chat | jira
gchat | google-chat
chat | slack; discord; google-chat; microsoft-teams | jira
notification | slack; discord | jira
notifications | slack; discord
alerts | slack; discord; google-chat | github
jira | jira | slack
atlassian | jira; trello | slack
ticket | jira; linear | slack
tickets | jira; linear
tasks | asana; clickup; hubspot | github
task | asana; clickup
project management | jira; asana; trello; monday | slack
linear | linear | jira
asana | asana
clickup | clickup
click up | clickup
trello | trello
monday | monday
monday.com | monday
notion | notion
mcp | mcp | slack
cursor | mcp | slack
codex | mcp
claude | mcp; google-analytics-4 | slack
claude code | mcp
windsurf | mcp
ai agent | mcp; n8n | slack
ai agents | mcp
developer | mcp; api-webhooks | slack
api | api-webhooks | slack
rest api | api-webhooks | slack
webhooks | api-webhooks; zapier | slack
web hooks | api-webhooks
webhook | api-webhooks; microsoft-teams | jira
indexnow | indexnow | slack
index now | indexnow
instant indexing | indexnow
yandex | indexnow | slack
business profile | google-business-profile | slack
google business | google-business-profile
gbp | google-business-profile | slack
gmb | google-business-profile
google my business | google-business-profile
local seo | google-business-profile | slack
google maps | google-business-profile; bigquery | slack
merchant | google-merchant-center | slack
merchant center | google-merchant-center
google shopping | google-merchant-center
product feed | google-merchant-center
plausible | plausible | matomo
matomo | matomo
piwik | matomo
fathom | fathom
posthog | posthog
post hog | posthog
umami | umami
callrail | callrail | slack
call rail | callrail
call tracking | callrail | slack
phone | callrail; google-business-profile | slack
clarity | microsoft-clarity | slack
heatmap | microsoft-clarity | slack
heatmaps | microsoft-clarity
heat map | microsoft-clarity
rage clicks | microsoft-clarity
bigquery | bigquery
big query | bigquery
sql | bigquery | slack
data warehouse | bigquery
server logs | server-logs | slack
log files | server-logs
logs | server-logs | slack
cloudflare | server-logs
fastly | server-logs
cloudfront | server-logs
vercel | vercel; server-logs | slack
netlify | netlify
deploy | vercel; netlify; github-action | slack
deployment | vercel; netlify
deployments | vercel; netlify
gmail | gmail-outlook | slack
outlook | gmail-outlook
email | gmail-outlook; audit-widget | slack
outreach | gmail-outlook | slack
link building | gmail-outlook
widget | audit-widget; highlevel | slack
embed | audit-widget | slack
gohighlevel | highlevel
go high level | highlevel
high level | highlevel
chrome | chrome-extension | slack
browser extension | chrome-extension
extension | chrome-extension
plugin | chrome-extension; wordpress | slack
add-on | chrome-extension
google docs | google-docs | github
zapier | zapier | n8n
automation | zapier; n8n | slack
no code | zapier; n8n
nocode | zapier; n8n
n8n | n8n | zapier
workflow | n8n; microsoft-teams | jira
send to jira | jira | slack
og | wordpress | callrail
open graph | wordpress; webflow | jira
zzqq
`;

const glossary = `
og | open-graph | search-console; google-search-console; canonical-tag; helpful-content
og tags | open-graph | json-ld
open graph | open-graph | json-ld
opengraph | open-graph
twitter | open-graph | json-ld
twitter card | open-graph
x card | open-graph | x-default
social | open-graph | json-ld
social media | open-graph
link preview | open-graph
404 | soft-404; http-status-codes; broken-links | lcp
404s | soft-404; http-status-codes; broken-links | lcp
soft 404 | soft-404 | lcp
soft 404s | soft-404 | lcp
soft404 | soft-404
301 | http-status-codes; redirect-chain | lcp
301s | http-status-codes; redirect-chain | lcp
302 | http-status-codes
302s | http-status-codes
200 | http-status-codes; soft-404
500s | http-status-codes
h1 | h1; heading-hierarchy | lcp
h1s | h1; heading-hierarchy | lcp
h1 tag | h1
h2 | heading-hierarchy | lcp
h2s | heading-hierarchy
heading | h1; heading-hierarchy | lcp
headings | h1; heading-hierarchy
heading structure | heading-hierarchy
canonical | canonical-tag | lcp
canonicals | canonical-tag
canonical tag | canonical-tag | lcp
canonical tags | canonical-tag
canonicalisation | canonical-tag
canonicalization | canonical-tag
rel canonical | canonical-tag
noindex | noindex; x-robots-tag | lcp
no index | noindex
no-index | noindex
robots | robots-txt; x-robots-tag | lcp
robots.txt | robots-txt | lcp
robots txt | robots-txt
robotstxt | robots-txt
x robots | x-robots-tag | lcp
x-robots-tag | x-robots-tag
sitemap | xml-sitemap | lcp
sitemaps | xml-sitemap
site map | xml-sitemap
xml sitemap | xml-sitemap
lastmod | lastmod | lcp
last mod | lastmod
crawl budget | crawl-budget | lcp
crawl | crawl-budget; robots-txt | cls
crawling | crawl-budget
indexability | indexability | lcp
indexing | indexability; mobile-first-indexing | lcp
indexation | indexability
status codes | http-status-codes | lcp
status code | http-status-codes
redirect | redirect-chain; http-status-codes | lcp
redirects | redirect-chain
redirection | redirect-chain
redirect chains | redirect-chain
url parameters | url-parameters | lcp
parameter | url-parameters
query string | url-parameters
faceted | faceted-navigation | lcp
facets | faceted-navigation
orphan | orphan-page | lcp
orphan pages | orphan-page
click depth | click-depth | lcp
crawl depth | click-depth
javascript | javascript-rendering; hydration | lcp
js rendering | javascript-rendering
rendering | javascript-rendering; server-side-rendering | crawl-budget
render | javascript-rendering; render-blocking
server side rendering | server-side-rendering
server-side | server-side-rendering
ssr | server-side-rendering | lcp
hydration | hydration
hydrate | hydration
title tag | title-tag | lcp
title tags | title-tag
titletag | title-tag
page title | title-tag
meta title | title-tag
meta description | meta-description | lcp
meta descriptions | meta-description
description meta | meta-description
serp snippet | title-tag; meta-description | lcp
alt text | alt-text | lcp
alt tags | alt-text
alt tag | alt-text
image alt | alt-text
duplicate content | duplicate-content | lcp
duplicated | duplicate-content
thin content | thin-content | lcp
doorway pages | thin-content
cannibalisation | keyword-cannibalization | lcp
cannibalization | keyword-cannibalization
keyword cannibalization | keyword-cannibalization
search intent | search-intent | lcp
user intent | search-intent
helpful content | helpful-content | lcp
eeat | e-e-a-t | lcp
e-e-a-t | e-e-a-t
eat | e-e-a-t
core web vitals | core-web-vitals; lcp; inp; cls | soft-404
cwv | core-web-vitals
web vitals | core-web-vitals
lcp | lcp; core-web-vitals | cls
largest contentful paint | lcp | cls
inp | inp; core-web-vitals | cls
interaction | inp
fid | inp | lcp
cls | cls; core-web-vitals | lcp
layout shift | cls | lcp
layout shifts | cls
ttfb | ttfb | lcp
time to first byte | ttfb
render blocking | render-blocking | lcp
renderblocking | render-blocking
page speed | core-web-vitals; lcp; render-blocking | soft-404
crux | crux | lcp
chrome ux report | crux
image optimisation | image-optimization | lcp
image optimization | image-optimization
optimise images | image-optimization
webp | image-optimization
avif | image-optimization
structured data | structured-data; json-ld | lcp
schema | structured-data; json-ld; local-business-schema | lcp
schema markup | structured-data; json-ld
json ld | json-ld; structured-data | lcp
json-ld | json-ld
jsonld | json-ld
rich results | rich-results | lcp
rich snippets | rich-results
breadcrumb | breadcrumbs | lcp
breadcrumbs | breadcrumbs
bread crumbs | breadcrumbs
author schema | author-schema | lcp
byline | author-schema
entity | entity | lcp
entities | entity
knowledge graph | entity
internal link | internal-links | lcp
internal linking | internal-links
anchor text | anchor-text | lcp
anchor texts | anchor-text
backlink | backlinks; link-gap | lcp
backlinks | backlinks
back links | backlinks
inbound links | backlinks
referring domain | referring-domains | lcp
link gap | link-gap | lcp
nofollow | nofollow | lcp
no follow | nofollow
sponsored | nofollow
ugc | nofollow
disavow | disavow | lcp
disavowing | disavow
broken link | broken-links | lcp
broken links | broken-links
dead links | broken-links
hreflang | hreflang; x-default | lcp
href lang | hreflang
multilingual | hreflang
x default | x-default | lcp
xdefault | x-default
ai overview | ai-overviews | lcp
ai overviews | ai-overviews
ai mode | ai-overviews
sge | ai-overviews
geo | generative-engine-optimization | lcp
generative engine optimisation | generative-engine-optimization
generative engine optimization | generative-engine-optimization
aeo | generative-engine-optimization
answer engine | generative-engine-optimization
ai seo | generative-engine-optimization
ai crawlers | ai-crawlers | lcp
gptbot | ai-crawlers | lcp
claudebot | ai-crawlers
llms.txt | llms-txt | lcp
llmstxt | llms-txt
llm | llms-txt; ai-crawlers | lcp
share of voice | share-of-voice | lcp
passage ranking | passage-ranking | lcp
ctr | ctr | lcp
click through rate | ctr
clickthrough | ctr
impressions | impressions | lcp
impression | impressions; ctr
striking distance | striking-distance | lcp
search console | search-console; impressions | lcp
gsc | search-console | lcp
nap | nap | lcp
local business | local-business-schema | lcp
localbusiness | local-business-schema
local seo | nap; local-business-schema | lcp
mobile first | mobile-first-indexing | lcp
mobile-first indexing | mobile-first-indexing
https | https | lcp
ssl | https | lcp
tls | https
indexnow | indexnow | lcp
index now | indexnow
ads | | nap; entity
security | https | lcp
zzqq
`;

const checks = `
404 | soft 404; Broken internal links | Missing H1
404s | soft 404; The 404 page | Missing H1
soft 404 | soft 404 | Missing H1
soft 404s | soft 404 | Missing H1
broken link | Broken internal links; Broken external links | Missing H1
broken links | Broken internal links; Broken external links
broken images | Broken images | Broken internal links
dead links | Broken internal links
h1 | Missing H1; Multiple H1s; H1 headings are too long | Broken images
h1s | Missing H1; Multiple H1s | Broken images
multiple h1 | Multiple H1s | Missing H1
missing h1 | Missing H1 | Multiple H1s
missing meta description | Missing meta description | Missing H1
meta description | Missing meta description; Meta description needs tightening | Missing H1
meta descriptions | Duplicate meta descriptions
description meta | Missing meta description
serp snippet | Missing meta description; Long title | Broken images
title | Generic title; Long title | Broken images
titles | Generic title; Long title
title tag | Duplicate title tags | Broken images
long title | Long title | Missing H1
long titles | Long title
generic title | Generic title
duplicate titles | Duplicate title tags
duplicate | Duplicate title tags; Duplicate meta descriptions | Broken images
duplication | Duplicate title tags
og | Canonical and og:url disagree; Social share image incomplete | Missing H1; Broken images; Wordpress; Google
open graph | Social share image incomplete | Missing H1
opengraph | Social share image incomplete
twitter | Social share image incomplete | Missing H1
social | Social share image incomplete | Missing H1
social share | Social share image incomplete; Social share image is not loadable
x card | Social share image incomplete | Missing H1
alt | Images missing alt attributes; Image alt text is too long | Missing H1
alt text | Images missing alt attributes; Image alt text is too long
alt tags | Images missing alt attributes
image alt | Images missing alt attributes
missing alt | Images missing alt attributes | Image alt text is too long
alternative text | must have alternative text
image | Broken images | Missing H1
images | Broken images; Images missing alt attributes
file name | Image file names
filenames | Image file names
canonical | Canonical and og:url disagree | Missing H1
canonicals | Canonical and og:url disagree
noindex | Noindex found; Noindex in raw HTML | Missing H1
indexing | can be indexed | Missing H1
indexed | can be indexed
redirect | redirect | Missing H1
redirects | redirect
redirection | redirect
301 | redirect
robots.txt | robots.txt | Missing H1
robotstxt | robots.txt
robots txt | robots.txt
sitemap | sitemap | Missing H1
sitemaps | sitemap
site map | sitemap
hreflang | hreflang | Missing H1
schema | LocalBusiness schema is missing; Ecommerce product pages are missing Product schema | Missing H1
schema markup | Product schema
product schema | Ecommerce product pages are missing Product schema | Missing H1
breadcrumb | BreadcrumbList schema | Missing H1
breadcrumblist | BreadcrumbList schema
structured data | Structured data JSON is invalid; Structured data is over-escaped | Missing H1
json ld | Structured data JSON is invalid; in JSON-LD and microdata | Missing H1
json-ld | in JSON-LD and microdata
jsonld | in JSON-LD and microdata
rich results | Structured data for rich results | Missing H1
microdata | in JSON-LD and microdata | Missing H1
entity | entity schema | Missing H1
local business | LocalBusiness schema is missing | Missing H1
localbusiness | LocalBusiness schema is missing
https | Page is not served over HTTPS; Non-HTTPS resources | Missing H1
non https | Non-HTTPS resources
nonhttps | Non-HTTPS resources
ssl | Page is not served over HTTPS | Missing H1
security | Page is not served over HTTPS | Missing H1
mixed content | Non-HTTPS resources
lcp | Lazy-loaded hero image | Missing H1
largest contentful paint | Lazy-loaded hero image
page speed | Slow rendered load; Lazy-loaded hero image | Missing H1
speed | Slow rendered load | Missing H1
slow | Slow rendered load; Slow resource requests | Missing H1
slowing | Shopify apps are slowing | Missing H1
performance | Slow rendered load | Missing H1
lazy loading | Lazy-loaded hero image
lazy load | Lazy-loaded hero image; Lazy-loaded images
lazyload | Lazy-loaded hero image
shopify | Shopify apps are slowing | Missing H1
wordpress | WordPress plugin | Missing H1
word press | WordPress plugin
plugins | WordPress plugin
ecommerce | Ecommerce product pages | Missing H1
e-commerce | Ecommerce product pages
accessibility | must have alternative text | Missing H1
iframe | Iframe without a title | Missing H1
frames | Frames must have a unique title
landmark | Landmarks should have a unique role
landmarks | Landmarks should have a unique role
aria | ARIA attributes must be used
aria attribute | ARIA attributes must be used
wcag | WCAG | Missing H1
audio | elements must have a captions track
video | elements must have captions
videos | elements must have captions
caption | captions
captions | captions
blink | <blink> elements are deprecated
<blink> | <blink> elements are deprecated
marquee | <marquee> elements
deprecation | elements are deprecated
lang attribute | lang attribute
button | button
buttons | button
label | label
labels | label
contrast | contrast
color contrast | contrast minimum
colour contrast | contrast minimum
viewport | Viewport meta tag missing | Missing H1
mobile | Viewport; Mobile visitors
poppy.json | poppy.json | Missing H1
poppy json | poppy.json
agent | Personal agents | Missing H1
agents | Personal agents
ai crawlers | AI crawlers get the title | Missing H1
ai answer | AI Answer Readiness
ai answers | AI Answer Readiness
pricing | pricing page has no Offer schema | Missing H1
offer schema | Offer schema
privacy | | Missing H1
do not sell | No Do Not Sell | Missing H1
cookie | cookie | Missing H1
cookies | cookie
clickbait | clickbait wording | Missing H1
year | newer year | Missing H1
outdated year | Outdated year in title
javascript title | Title changed by JavaScript
title javascript | Title changed by JavaScript
backlinks | Backlinks point at broken | Missing H1
back links | Backlinks point at broken
external links | Broken external links | Broken internal links
internal links | Broken internal links | Broken external links
internal urls | Internal URLs are hard
url | Internal URLs are hard
urls | Internal URLs are hard
base tag | The <base> tag
<base> | The <base> tag
amp | AMP versions | Missing H1
bimi | BIMI record | Missing H1
svg | BIMI record; <svg> elements
logo | BIMI record
events | Several events share one page
tool name | Two agent tools share a name
open-graph | Social share image incomplete
readability | | Broken images
google | retired | Missing H1
retiring | retired
escaped | over-escaped
invalid json | Structured data JSON is invalid
opportunities | Structured data opportunity
opportunity | Structured data opportunity
merchant listing | merchant listing details
search pages | can be indexed
unknown url | Unknown URLs return 200
zzqq
`;

const docs = `
cancellation | billing | crawler
cancel | billing
canceling | billing
cancelling | billing
cancelled | billing
cancel subscription | billing
cancel plan | billing
cancel my plan | billing
pause | billing
pause plan | billing
unsubscribe | billing
invoicing | billing
invoice | billing
invoices | billing
receipt | billing
receipts | billing
billing | billing | crawler
payment | billing; refunds
payments | billing; refunds
card | billing
update card | billing
upgrade | billing
downgrade | billing
switch plans | billing
plan | plans; billing
plans | plans; billing
pricing | plans
price | plans
prices | plans
cost | plans
subscription | billing; plans
refund | refunds | keyboard-shortcuts
refunds | refunds
refunding | refunds
money back | refunds
chargeback | refunds
referral | referrals | n8n
referrals | referrals
discount | referrals
coupon | referrals
affiliate | referrals
delete account | delete-account
deleting account | delete-account
close account | delete-account
export data | delete-account
gdpr | delete-account
sign in | sign-in
signin | sign-in
sign-in | sign-in
signing in | sign-in
login | sign-in
log in | sign-in
password | sign-in
passkey | sign-in
passkeys | sign-in
magic link | sign-in
2fa | sign-in
reset password | sign-in
forgot password | sign-in
two factor | sign-in
how do i cancel | billing
cancel my subscription | billing
get refund | refunds
get a refund | refunds
sso | company-sso
single sign on | company-sso
saml | company-sso
okta | company-sso
google workspace | company-sso
verify | verify-site
verification | verify-site
verifying | verify-site
ownership | verify-site
dns txt | verify-site
dns record | verify-site
first audit | first-audit
audit first | first-audit
getting started | first-audit
run audit | first-audit
firewall | crawler
cloudflare | crawler
bot protection | crawler
user agent | crawler
useragent | crawler
403 | crawler
blocked | crawler
bulk | add-sites-in-bulk
upload csv | add-sites-in-bulk
many sites | add-sites-in-bulk
report | read-report
reports | read-report
score | read-report
scoring | read-report
scores | read-report
retention | report-history
compare reports | report-history
comparing reports | report-history
comparison | report-history
share report | share-report
sharing reports | share-report
pdf | share-report; agency-white-label
pdfs | share-report
download pdf | share-report
export csv | share-report
excel | excel-export
xlsx | excel-export
fix files | fix-files
download fixes | fix-files
checklist | fix-files
github | github-pull-requests
pull request | github-pull-requests
pull requests | github-pull-requests
cms | cms-fixes
wordpress | cms-fixes
rerun | repair-queue
rerunning | repair-queue
repair | repair-queue
shortcuts | keyboard-shortcuts
shortcut | keyboard-shortcuts
keyboard | keyboard-shortcuts
cmd+k | keyboard-shortcuts
search console | google-search-console; search-console-numbers
searchconsole | google-search-console
gsc | google-search-console
ga4 | google-search-console; search-console-numbers
google analytics | google-search-console
numbers differ | search-console-numbers
numbers differing | search-console-numbers
bing webmaster | bing-webmaster-tools
google ads | ads-accounts
microsoft advertising | ads-accounts
ppc | ads-accounts
adwords | ads-accounts
competitor ads | competitor-ads
competitors ads | competitor-ads
monitoring | monitoring-and-alerts
monitor | monitoring-and-alerts
alerts | monitoring-and-alerts
uptime | monitoring-and-alerts
weekly checks | monitoring-and-alerts
chrome extension | chrome-extension
ai visibility | ai-visibility
ai answers | ai-visibility
brand mentions | ai-visibility
ai mode | ai-search-history
content brief | content-briefs
content briefs | content-briefs
content grade | content-inventory
rank tracking | rank-tracking
ranking | rank-tracking
rankings | rank-tracking
backlinks | backlinks
back links | backlinks
link opportunities | backlinks
keyword research | keyword-research
keyword ideas | keyword-research
post stack | post-stack
amazon | amazon-search | refunds
maps | maps-rankings
google maps | maps-rankings
business profile | business-profile
holiday hours | business-profile
reviews | get-reviews
review | get-reviews
tripadvisor | get-reviews
trustpilot | get-reviews
white label | agency-white-label
whitelabel | agency-white-label
white-label | agency-white-label
branding | agency-white-label
logo | agency-white-label
report domain | report-domains
subdomain | report-domains
audit widget | audit-widget
lead capture | audit-widget
embed | audit-widget
client reporting | client-reporting
clients | win-clients; client-reporting
win clients | win-clients
proposal | win-clients
proposals | win-clients
teammates | teammates
team members | teammates
invite | teammates
inviting | teammates
install app | install-app
installing | install-app
push alerts | install-app
pwa | install-app
bigquery | bigquery-export
big query | bigquery-export
callrail | callrail
call rail | callrail
clarity | microsoft-clarity
plausible | privacy-analytics
matomo | privacy-analytics
posthog | privacy-analytics
vercel | deploy-hooks
netlify | deploy-hooks
deployment | deploy-hooks
deploys | deploy-hooks
hubspot | send-to-trackers
trello | send-to-trackers
clickup | send-to-trackers
notion | send-to-trackers
migration | site-migration
migrating | site-migration
redirect map | site-migration
key page | key-page-watch
ip allowlist | ip-allowlist
ip allow list | ip-allowlist
vpn | ip-allowlist
templates | meta-templates
meta templates | meta-templates
indexnow | index-now
index now | index-now
n8n | n8n
api | api-keys
api key | api-keys
apikey | api-keys
api keys | api-keys
token | api-keys
webhook | webhooks
webhooks | webhooks
web hooks | webhooks
mcp | mcp
cursor | mcp
codex | mcp
404 | | referrals
zzqq
`;

export const TABLES = { tools, integrations, glossary, checks, docs };
