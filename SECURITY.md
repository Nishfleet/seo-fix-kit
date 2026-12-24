# Security

Report a vulnerability privately through GitHub: open the Security tab of this repository and choose "Report a vulnerability". Do not open a public issue.

Supported: the `main` branch. You get a reply within 7 days.

## Fetching visitor-supplied URLs

The free check, the live tools and the audits fetch URLs that visitors type. Their direct fetches go through `fetchPublicUrl` in `shared/url-safety.js`, which refuses private and local addresses, ports other than 80, 443, 8080 and 8443, and redirects to any scheme other than http and https. Before each hop it also asks Cloudflare DNS over HTTPS whether the host name resolves to a private address.

That DNS check and the fetch itself resolve the name separately, so a record with a short TTL can answer with a public address to the check and a private one to the fetch (DNS rebinding). Today this reaches nothing: a Worker's `fetch` goes out to the public internet only, and the Worker has no binding into a private network. `test/url-safety-redirects.test.mjs` fails if `cloudflare.config.ts` gains a VPC, tunnel, Hyperdrive, mTLS or service binding. If private connectivity is ever needed, put it in a separate Worker and keep the code that fetches visitor URLs in a Worker without it.
