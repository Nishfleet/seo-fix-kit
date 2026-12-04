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

## Before submitting

- Charges go through Shopify Billing (rule 1.2). This is the next PR; don't submit
  before it merges.
- In the Partner Dashboard: a 1200 x 1200 icon, 3 to 6 screenshots at 1600 x 900, a
  2 to 3 minute screencast of install and the first audit, the privacy policy URL
  (`https://seofixkit.com/privacy`), and an emergency email and phone.
- Testing instructions: a development store with the app installed, and a sign-in
  that needs no 2FA.
- Run the automated checks and Shopify's AI self-review before you press Submit.
  Review currently takes about 3 to 8 weeks.
