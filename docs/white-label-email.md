# White-label client emails

Agencies on Agency Workspace send client-facing emails in their own name. These emails are portal invites, portal sign-in links and scheduled client report emails. Proposals don't send email to clients; they're links the agency shares itself.

## What the app does

Settings live in Clients > Settings (`GET/PUT /api/agency/sender`, `POST /api/agency/sender/verify`, table `agency_sender_settings`, migration `0152_agency_round2.sql`).

| Setting | Effect |
| --- | --- |
| Sender name | Always applied. The From display name is this name, or the agency name from report branding if it is empty. The email header and footer show this name instead of SEO Fix Kit. |
| Replies go to | Always applied as `Reply-To`. If empty, scheduled client reports reply to the agency's login email, and portal emails use `SEOFIXKIT_REPLY_TO`. |
| Send from your domain | Optional. Used as the From address only when **both** checks pass: (1) the agency added the TXT record `_seofixkit-sender.<domain>` with the value shown in Settings, and pressed Check DNS, and (2) the owner lists the domain in `SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS`. Otherwise mail goes from the address in `SEOFIXKIT_EMAIL_FROM` with the agency's display name. |

If the agency changes the address to a different domain, the domain must be verified again. The resolution logic is `resolveSender` in `shared/agency-kit.js`, and it is tested in `test/agency-email-sender.test.mjs`.

## Switched off for now

"Send from your domain" and the DNS panel are hidden behind `SENDER_DOMAINS_ENABLED = false` in `shared/feature-switches.js`, and Settings asks agencies to email support instead. The reason is the first Cloudflare constraint below: a domain can only send if its DNS zone is on our account, which no agency will do. Sender name and Reply-To still work. The API, the saved addresses and their verification are unchanged, so a domain we already host and onboarded keeps sending.

The scheduled job `recheckSenderDomains` re-checks the TXT record of every verified domain on the allow-list once a week. When the record is missing on two checks in a row (a day apart), `verified_at` is cleared and mail falls back to `SEOFIXKIT_EMAIL_FROM` with the agency name. A failed DNS lookup does not count.

Turning it back on needs a provider with per-customer domain identities (Postmark, SES or Resend), a second sending adapter beside the Cloudflare binding, and an email to the agency when a re-check fails.

## Cloudflare constraints (checked 2026-12-05)

The Worker sends through the `send_email` binding (`env.EMAIL`, Cloudflare Email Service). Constraints that matter here:

- **The From address must be on a domain onboarded to Email Service on the SEO Fix Kit Cloudflare account.** A sender on a domain that isn't onboarded is rejected. This is why a DNS TXT check alone is not enough, and why the owner allow-list exists.
- Onboarding a domain (dashboard: Compute > Email Service > Email Sending > Onboard Domain, or the zone `email/sending/subdomains` API) adds DNS records on a `cf-bounce` subdomain: an MX record for bounces and a TXT record for DKIM. SPF/DKIM must be in place before sending. Propagation takes 5 to 15 minutes on Cloudflare DNS, and up to 24 hours elsewhere.
- In practice onboarding means the domain's DNS is a zone on our Cloudflare account, so an agency domain whose DNS lives elsewhere cannot be onboarded without moving its zone (or a sending subdomain) onto our account.
- `send()` takes `from` as a string or `{ name, email }`, plus `replyTo`, `headers`, `text`, `html` and attachments (see `EmailMessageBuilder` in `@cloudflare/workers-types`). We send `{ name, email }`.
- At most 50 recipients across `to`/`cc`/`bcc` per message. Custom headers are capped at 16 KB in total.
- Sending to arbitrary recipients needs Workers Paid. Third-party sources list $5/month with 3,000 outbound emails included, then $0.35 per 1,000. New accounts get a daily quota that Cloudflare doesn't publish. It grows with sending history, and it can be raised through a request form on the limits page. Over the quota, the binding throws `E_DAILY_LIMIT_EXCEEDED`. We already pay for Workers Paid, so there is no new subscription.
- Mail sent from a Worker shows as "dropped" in the Email Routing summary even when it was delivered.

Sources: Cloudflare Email Service docs (limits, send bindings, Workers API, get started), plus third-party summaries for pricing. Re-check https://developers.cloudflare.com/email-service/platform/limits/ before raising volumes; this container could not open developers.cloudflare.com directly.

## Owner steps to turn on an agency's own domain

1. The agency saves "Send from your domain" (for example `reports@acme.com`) in Clients > Settings. Then it adds the TXT record shown there and presses Check DNS. The badge then says "Waiting for setup".
2. Onboard the domain in Cloudflare: Compute > Email Service > Email Sending > Onboard Domain. The domain's DNS zone must be on the SEO Fix Kit account. Let Cloudflare add the `cf-bounce` MX and DKIM TXT records, and wait until the domain shows as verified.
3. Add the domain to the Worker variable `SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS` as a comma list, for example `acme.com,agency-two.co.uk`, in `cloudflare.config.ts` or the dashboard, then deploy.
4. In Settings the badge now says "Sending from your domain", and the From line shows the agency address. Send a portal invite to yourself and check SPF/DKIM pass in the headers.

To withdraw a domain, remove it from `SEOFIXKIT_WHITE_LABEL_SENDER_DOMAINS` and deploy. Mail falls back to `SEOFIXKIT_EMAIL_FROM` with the agency name immediately.
