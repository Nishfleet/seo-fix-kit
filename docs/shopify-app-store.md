# Shopify App Store listing

`integrations/shopify/` holds the app config and the JSON-LD theme app embed. Deploy it
with `shopify app config link`, then `shopify app deploy`, from that folder.

## How install works

1. Shopify opens `https://seofixkit.com/shopify?shop=…&hmac=…`. The Worker checks the
   HMAC and sends the merchant straight to Shopify OAuth, before showing any screen
   (rules 2.3.1 and 2.3.2).
2. `/api/shopify/callback` exchanges the code for an expiring offline token
   (`expiring: 1`; rule 3.1). It reads the shop's name, email and primary domain, and
   saves the store as a fix connection.
3. If the shop's email is new to SEO Fix Kit, or the account was first made by this
   shop, the merchant is signed in and lands on `/beta?url=https://<primary domain>/`,
   where the audit starts on its own. If the email already belongs to another account,
   the merchant signs in with an email link instead, so a store can't open someone's
   existing account.
4. Opening the app again from the Shopify admin goes through the same steps (rule 2.3.4).

Tokens refresh an hour after issue, inside `loadConnection`. Older non-expiring tokens
are exchanged for expiring ones the first time they are used, ahead of Shopify
rejecting them on 1 April 2027.

## Billing

Accounts with a store installed from Shopify pay through Shopify Billing (rule 1.2), at
the same prices as on seofixkit.com. Everyone else keeps paying through Dodo.

- Fix Pack: `appPurchaseOneTimeCreate`. Pro and Agency Workspace:
  `appSubscriptionCreate`, every 30 days, replacing the current plan right away, so
  merchants can move between plans themselves (rule 1.2.3).
- Prices come from the Dodo products (USD), so a price change in Dodo also changes
  the Shopify charge.
- After the merchant approves, Shopify sends them to `/api/shopify/billing/return`.
  The Worker checks the charge with Shopify before it unlocks anything. Development
  stores get test charges, and those Fix Packs are marked as tests.
- If the merchant approves and never comes back, `app_purchases_one_time/update`
  unlocks the Fix Pack, Repair Sprint or add-on instead. A scheduled job also checks
  unpaid Shopify orders from the last 3 days. Either way the charge is checked with
  Shopify first, and an order is unlocked once.
- `app_subscriptions/update` and `app/uninstalled` turn the plan off when a
  subscription is cancelled, declined, frozen or expired.
- "Manage billing" opens the store's Shopify billing page.
- Refunds you give in the Partner Dashboard are not synced. Mark the order refunded in
  admin as well.

## Before submitting

- **IP allowlist (required for public apps since 20 Nov 2026).** Without one, the app is
  delisted and blocked from new installs, and bulk operations fail. Every Admin API
  call leaves from the `ShopifyEgress` Durable Object, pinned to Eastern North America
  (`locationHint: "enam"`, `worker/lib/shopify-egress.js`), so the list only needs
  Cloudflare in two countries. In the Dev Dashboard, open the app's Settings, then
  IP allowlist, then Manage:
  1. Add the ASN `AS13335` (Cloudflare), limited to the United States and Canada.
  2. Run "Test against recent traffic" after the deploy that adds `ShopifyEgress` has
     served real calls for a few days. It should report no blocked requests.
  3. Turn on Enforcement.
  If the test shows calls from other countries, keep enforcement off and check that
  the deploy includes the `SHOPIFY_EGRESS` binding.
- **Theme edits need Shopify's approval.** The robots.txt fix writes
  `templates/robots.txt.liquid` with `themeFilesUpsert`, which public apps may use only
  with an approved Online Store Protected Scope Exemption for `write_themes`. In the
  Partner Dashboard, send the exemption request. The use case: merchant-approved
  robots.txt edits, previewed first and reversible, one file, no other theme changes.
  Until it's approved, leave `SHOPIFY_THEME_WRITES` unset: Shopify stores then get the
  robots.txt text to copy into the theme code editor instead of an Apply button. Once
  it's approved, set `SHOPIFY_THEME_WRITES=true` on the Worker. If it's denied, take
  `read_themes` and `write_themes` out of `shopify.app.toml` and `SHOPIFY_SCOPES`.
- **Translated SEO needs two new scopes.** `read_translations` and `write_translations`
  are in `shopify.app.toml` and `SHOPIFY_SCOPES`, so the next `shopify app deploy`
  asks every store to approve them (stores that haven't stay on hand edits for translated
  pages). After the deploy, set `SHOPIFY_TRANSLATION_WRITES=true` on the Worker. Fixes
  to `/fr/`-style pages then write the French SEO title and description as translations
  instead of listing them under "need a hand edit".
- The App Store submission rules of 10 Nov 2026 (adoption, identity verification and a
  cooldown between submissions) apply to the Partner account. Check them in the Partner
  Dashboard before you submit.

- In the Partner Dashboard: a 1200 x 1200 icon, 3 to 6 screenshots at 1600 x 900, a
  2 to 3 minute screencast of install and the first audit, the privacy policy URL
  (`https://seofixkit.com/privacy`), and an emergency email and phone.
- Testing instructions: a development store with the app installed, and a sign-in
  that needs no 2FA.
- Run the automated checks and Shopify's AI self-review before you press Submit.
  Review currently takes about 3 to 8 weeks.
