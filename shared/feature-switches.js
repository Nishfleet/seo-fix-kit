export const SOCIAL_LEADS_ENABLED = false;

/** @description "Send from your domain" for agency client emails. Off until there is a sending provider that lets an agency verify its own domain with DNS records it adds itself; today a domain can only send if its DNS zone sits on our Cloudflare account. Sender name and Reply-To keep working. Saved addresses and their verification stay put. */
export const SENDER_DOMAINS_ENABLED = false;
