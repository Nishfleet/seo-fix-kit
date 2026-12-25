# Pricing and packaging flags

Anything that changes what customers pay is off until its env var is set. The
pure helpers live in `shared/pricing-flags.js`. Set each as a Worker secret or
var: `npx cf workers secrets update NAME --worker seo-fix-kit --text value`.

| Env var | What it turns on | Owner step first |
| --- | --- | --- |
| `SEOFIXKIT_DISCOUNT_CODES=true` | Dodo checkout shows a discount code field (`feature_flags.allow_discount_code: true`). Referral codes applied by the server keep working. | Create the codes in Dodo. |
| `SEOFIXKIT_NONPROFIT_DISCOUNT_CODE` | Student and nonprofit request form under Billing, plus a line on /pricing. | Create the Dodo discount code (for example 50% off Pro) and set its code here. |
| `DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_10_ID` | "$10 data top-up" under Billing, for paid plans. | Create a one-time $10 Dodo product. |
| `DODO_SEOFIXKIT_PRODUCT_RANK_DAILY_500_ID` | "500 daily keywords" under Billing, for Pro and Agency Workspace. A monthly subscription: each payment covers 31 days and adds $10 of paid data. | Create a $15 a month subscription product in Dodo. |
| `DODO_SEOFIXKIT_PRODUCT_DATA_CREDITS_25_ID` | "$25 data top-up" under Billing, for paid plans. | Create a one-time $25 Dodo product. |
| `DODO_SEOFIXKIT_PRODUCT_AGENCY_SITES_5_ID` | "+5 client sites" under Billing, for active Agency workspaces. | Create a one-time Dodo product. |
| `DODO_SEOFIXKIT_PRODUCT_SEATS_5_ID` | "+5 team seats" under Billing, for active Agency workspaces. | Create a one-time Dodo product. |
| `SEOFIXKIT_PRO_SEATS` | Number of teammates a Pro owner may invite, and an "Invite N teammates" line on the Pro card. Default 0. | Decide the number. |
| `SEOFIXKIT_VAT_INVOICES=true` | "VAT/GST invoices with your tax ID; reverse charge where it applies." in the /pricing FAQ. | Confirm Dodo's "purchase as a business" with tax ID is on. |
| `SEOFIXKIT_INVOICE_BILLING_EMAIL` | "Prefer to pay yearly by invoice or bank transfer? Email …" on /agencies and the /pricing Agency card. | Pick the sales address. |
| `AGENCY_BOOKING_URL` | "Book a 15-minute call" on /agencies and the /pricing Agency card, with two optional questions (client sites, current SEO tool). `/agencies/book` redirects to this link in a new tab with the answers in `notes` (Cal.com) or `a1` (Calendly). Shown only for an `https://cal.com/...` or `https://calendly.com/...` link; anything else shows nothing. | Create the 15-minute event in Cal.com or Calendly (for Calendly, make the first invitee question a free-text one). |

## Paid-data allowance

Always on. Billing and the rank tracking, AI Overviews and Maps grid panels show
"Paid data this month: $x of $y", with a warning at 80% and 100%. The budget is
`MONTHLY_DATA_BUDGET_USD` in `shared/spend-budget.js` plus any top-ups bought
this calendar month (UTC). Owners get one email at 80% and one at 100% each
month (lifecycle kinds `data-allowance-80:YYYY-MM` and `data-allowance-100:YYYY-MM`).
Read endpoint: `GET /api/billing/data-allowance`.

## Top-ups and add-ons

- One-time payments only, never a subscription. The webhook matches a payment
  whose cart holds exactly one of the product IDs above, checks brand and
  business, and grants it once per Dodo payment ID (`addon_purchases`, primary
  key `payment_id`).
- A data top-up adds its amount to the month it was bought in. Unused credit
  does not roll over.
- Site and seat add-ons raise the Agency limits for as long as Agency is active.
- `refund.succeeded`, `dispute.opened`, `dispute.accepted` and `dispute.lost`
  take the grant back. A won dispute does not restore it; grant it again by hand.

## Student and nonprofit discount

1. The owner asks under Billing. An .edu, .edu.xx, .ac.xx or .org email can send
   it blank; anyone else writes a short note.
2. You get an ops alert email. List requests with
   `GET /admin/discount-requests`, then
   `POST /admin/discount-requests/<id>/approve` (or `/decline`), with the admin
   session or `Authorization: Bearer $ADMIN_EXPORT_TOKEN`.
3. The code is applied server-side to that owner's next Pro checkout, ahead of
   any referral code, and marked used once their Pro subscription starts.

## Pro seats

Teammates are free for every workspace during the beta (`BETA_AGENCY_LIMITS`
gives 10), so `SEOFIXKIT_PRO_SEATS` only raises a Pro owner's limit when it is
above that. It matters once the beta allowance is lowered.
