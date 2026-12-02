import assert from "node:assert/strict";
import { test } from "node:test";
import fc from "fast-check";
import {} from "../shared/audit-engine.js";
import {} from "../shared/fix-patterns.js";
import {} from "../shared/url.js";
import { fetchPublicUrl, isPrivateHostname, resolvesToPrivateAddress } from "../shared/url-safety.js";
const hostLabel = fc.stringMatching(/^[a-z0-9]([a-z0-9-]{0,10}[a-z0-9])?$/);
const domain = fc
  .tuple(fc.array(hostLabel, { minLength: 1, maxLength: 3 }), fc.constantFrom("com", "org", "dev", "co.uk"))
  .map(([labels, tld]) => `${labels.join(".")}.${tld}`);
const octet = fc.integer({ min: 0, max: 255 });
const privateIpv4 = fc.oneof(
  fc.tuple(fc.constantFrom(0, 10, 127), octet, octet, octet),
  fc.tuple(fc.constant(169), fc.constant(254), octet, octet),
  fc.tuple(fc.constant(172), fc.integer({ min: 16, max: 31 }), octet, octet),
  fc.tuple(fc.constant(192), fc.constant(168), octet, octet),
  fc.tuple(fc.constant(100), fc.integer({ min: 64, max: 127 }), octet, octet),
  fc.tuple(fc.integer({ min: 224, max: 255 }), octet, octet, octet)
);
function hex(high, low) {
  return `${((high << 8) | low).toString(16)}`;
}

function ipv6Embeddings([a, b, c, d]) {
  return [
    `::ffff:${a}.${b}.${c}.${d}`,
    `::ffff:${hex(a, b)}:${hex(c, d)}`,
    `::${hex(a, b)}:${hex(c, d)}`,
    `::ffff:0:${hex(a, b)}:${hex(c, d)}`,
    `64:ff9b::${hex(a, b)}:${hex(c, d)}`,
    `2002:${hex(a, b)}:${hex(c, d)}::`,
    `2002:${hex(a, b)}:${hex(c, d)}:1:2:3:4:5`
  ];
}

function dnsAnswer(records) {
  return new Response(JSON.stringify({ Status: 0, Answer: records }), { status: 200 });
}

test("DNS guard fails closed when a lookup errors or is refused", async () => {
  await fc.assert(
    fc.asyncProperty(
      domain,
      fc.constantFrom("throw", 500, 429, 403),
      fc.constantFrom("A", "AAAA"),
      async (host, failure, failing) => {
        const fetcher = async (url) => {
          if (!url.endsWith(`type=${failing}`)) return dnsAnswer([]);
          if (failure === "throw") throw new Error("network down");
          return new Response("", { status: failure });
        };
        const original = console.error;
        console.error = () => {};
        try {
          assert.equal(await resolvesToPrivateAddress(host, fetcher), true);
        } finally {
          console.error = original;
        }
      }
    ),
    { numRuns: 60 }
  );
});

test("guarded fetches never reach a host the resolver or literal check calls private, across redirects", async () => {
  const hop = fc.oneof(
    domain.map((host) => ({ host, private: false })),
    domain.map((host) => ({ host, private: true })),
    privateIpv4.map((octets) => ({ host: octets.join("."), private: true })),
    privateIpv4.map((octets) => ({ host: `[${ipv6Embeddings(octets)[2]}]`, private: true }))
  );
  await fc.assert(
    fc.asyncProperty(fc.array(hop, { minLength: 1, maxLength: 7 }), async (chain) => {
      const privateHosts = new Set(
        chain.filter((entry) => entry.private).map((entry) => entry.host.replace(/^\[|\]$/g, ""))
      );
      const fetched = [];
      const fetcher = async (url) => {
        fetched.push(new URL(url).hostname);
        const index = fetched.length;
        if (index >= chain.length) return new Response("ok", { status: 200 });
        return new Response("", { status: 302, headers: { location: `https://${chain[index].host}/next` } });
      };
      const resolver = async (hostname) => privateHosts.has(hostname.replace(/^\[|\]$/g, ""));
      await fetchPublicUrl(fetcher, `https://${chain[0].host}/`, {}, { privateAddressResolver: resolver }).catch(
        () => {}
      );
      for (const hostname of fetched) {
        assert.equal(privateHosts.has(hostname.replace(/^\[|\]$/g, "")), false, hostname);
        assert.equal(isPrivateHostname(hostname), false, hostname);
      }
    }),
    { numRuns: 200 }
  );
});

test("guarded fetches give up after the redirect cap instead of following a loop", async () => {
  const fetcher = async (url) => new Response("", { status: 302, headers: { location: `${url}x` } });
  await assert.rejects(fetchPublicUrl(fetcher, "https://example.com/", {}, { maxRedirects: 2 }), /Too many redirects/);
});
