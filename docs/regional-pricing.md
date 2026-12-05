# Regional prices

Visitors in lower-income countries see and pay a lower price. The country is
Cloudflare's IP country (`request.cf.country`), read on the server for the
pricing page, the price preview and checkout alike; the browser never sends it.
The country list and the product lookup live in `shared/regional-pricing.js`.

| Tier | Discount | Countries (World Bank low and lower-middle income, then upper-middle) |
| --- | --- | --- |
| T1 | about 60% | India, Pakistan, Bangladesh, Nepal, Sri Lanka, Philippines, Vietnam, Egypt, Nigeria, Kenya, Ghana, Morocco, Tunisia and most of Africa and Central Asia |
| T2 | about 40% | Brazil, Mexico, Colombia, Argentina, Peru, Turkey, Indonesia, Malaysia, Thailand, South Africa, the Balkans and the Caucasus |

## Setup

Create one Dodo product per plan and tier, then set its ID. A tier stays
hidden, and buyers there pay the normal price, until its ID is set.

| Env var | Dodo product | Suggested price |
| --- | --- | --- |
| `DODO_SEOFIXKIT_PRODUCT_FIX_PACK_T1_ID` | Fix Pack (T1), one-time | $39, raised to $119 on day 30 |
| `DODO_SEOFIXKIT_PRODUCT_FIX_PACK_T2_ID` | Fix Pack (T2), one-time | $59, raised to $179 on day 30 |
| `DODO_SEOFIXKIT_PRODUCT_MONITORING_T1_ID` | Pro (T1), monthly | $39/mo |
| `DODO_SEOFIXKIT_PRODUCT_MONITORING_T2_ID` | Pro (T2), monthly | $59/mo |
| `DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_T1_ID` | Pro (T1), yearly | $390/yr |
| `DODO_SEOFIXKIT_PRODUCT_MONITORING_ANNUAL_T2_ID` | Pro (T2), yearly | $590/yr |
| `DODO_SEOFIXKIT_PRODUCT_AGENCY_T1_ID` | Agency Workspace (T1), monthly | $99/mo |
| `DODO_SEOFIXKIT_PRODUCT_AGENCY_T2_ID` | Agency Workspace (T2), monthly | $149/mo |
| `DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_T1_ID` | Agency Workspace (T1), yearly | $990/yr |
| `DODO_SEOFIXKIT_PRODUCT_AGENCY_ANNUAL_T2_ID` | Agency Workspace (T2), yearly | $1,490/yr |

Set them as Worker secrets:
`npx cf workers secrets update DODO_SEOFIXKIT_PRODUCT_FIX_PACK_T1_ID --worker seo-fix-kit --text pdt_...`.

- A regional ID only takes effect when the plan's normal ID is set too, and a
  regional yearly product only when the normal yearly product is set.
- Price the products in USD so the early-bird line works. Dodo's adaptive
  currency still shows the local currency at checkout.
- Fix Pack early bird: the site shows the T1 and T2 early-bird prices against
  the regular ones above for the same 30 days as the main offer. On day 30
  (13 January 2027) raise both regional Fix Pack prices in Dodo, as for the
  main one. Change the numbers in `PRICE_TIERS` if you pick other prices.
- The Repair Sprint has no regional price.
- Webhooks accept the normal and every set regional product as the same plan.
  Don't remove a regional ID while its orders or subscriptions are still open,
  or their later webhooks will be refused.

## Abuse

A regional checkout prefills the billing country and sets Dodo's
`feature_flags.allow_customer_editing_country` to `false`, so the buyer can't
switch to another country at checkout. A VPN can still show the lower price,
but paying it needs a billing address in that country.
