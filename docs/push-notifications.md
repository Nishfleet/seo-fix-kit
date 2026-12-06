# Installable app and push alerts

SEO Fix Kit can be installed from the browser (web app manifest at
`public/manifest.webmanifest`, icons `public/icon-*.png`) and sends Web Push
alerts to devices that opt in. Push uses the open Web Push protocol with
VAPID keys we hold ourselves, so there is no push vendor or monthly fee.

## Owner setup (once)

1. `npm run push:keys` prints a key pair.
2. Set three Worker secrets: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and
   `VAPID_SUBJECT` (`mailto:support@seofixkit.com`).

Until both keys are set, the card on **Alerts & API** says push is not
switched on and nothing is sent. Rotating the keys unsubscribes every device.

## How it works

- `public/sw.js` shows the notification and opens the linked page on click.
  The app registers it after sign-in.
- `push_subscriptions` (migration 0150) keeps one row per device: the person's
  own email, the endpoint, its keys and the alert kinds they picked.
- `worker/lib/web-push.js` encrypts each message (RFC 8291, aes128gcm) and
  signs a VAPID token (RFC 8292) with Web Crypto. Endpoints must belong to a
  browser push service (Google, Mozilla, Apple, Microsoft), so the Worker never
  posts to an arbitrary URL.
- Workspace alerts go out from `deliverApiWebhooks`, so every alert that
  already reaches webhooks and chat also reaches push: critical page changes,
  click and ranking drops, regressions, broken connections, silent crawlers,
  expiring domains and failed audits. They reach the owner and every active
  teammate who picked that kind. "Assigned to you" goes only to the assignee.
- A device that answers 404 or 410, or fails five times in a row, is removed.
- `test/web-push.test.mjs` checks the encryption against the RFC 8291 worked
  example byte for byte.
