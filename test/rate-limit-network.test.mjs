import assert from "node:assert/strict";
import { test } from "node:test";
import { hmacSha256Hex, networkOf, requestNetworkHash, sha256Hex } from "../worker/lib/security.js";
import { checkHtml, publicCheckQuotaChecks } from "../worker/routes/public-check.js";

const from = (ip) => new Request("https://seofixkit.com/api/public-check", { headers: { "cf-connecting-ip": ip } });
const KEY = "a2V5LWZvci10ZXN0cy1vbmx5LW5vdC1hLXJlYWwtc2VjcmV0";

test("an IPv6 visitor is one network per /64, an IPv4 visitor per address", () => {
  assert.equal(networkOf("2001:db8:1:2:3:4:5:6"), "2001:db8:1:2::/64");
  assert.equal(networkOf("2001:DB8:0001:0002::ffff"), "2001:db8:1:2::/64");
  assert.equal(networkOf("[2001:db8:1:2::1]"), "2001:db8:1:2::/64");
  assert.equal(networkOf("2001:db8:1:3::1"), "2001:db8:1:3::/64");
  assert.equal(networkOf("64:ff9b::192.0.2.1"), "64:ff9b:0:0::/64");
  assert.equal(networkOf("::ffff:198.51.100.7"), "198.51.100.7");
  assert.equal(networkOf("203.0.113.9"), "203.0.113.9");
  assert.equal(networkOf(""), "unknown");
});

test("rate-limit keys hash the network with the deploy's key, so a whole /64 shares one bucket", async () => {
  const env = { FIX_APPLY_ENCRYPTION_KEY: KEY };
  const a = await requestNetworkHash(from("2001:db8:1:2::1"), env);
  const b = await requestNetworkHash(from("2001:db8:1:2:ffff:ffff:ffff:fffe"), env);
  const other = await requestNetworkHash(from("2001:db8:1:3::1"), env);
  assert.equal(a, b);
  assert.notEqual(a, other);
  assert.equal(a, (await hmacSha256Hex(KEY, "rate-limit-network:2001:db8:1:2::/64")).slice(0, 32));
  const v4 = await requestNetworkHash(from("203.0.113.9"), env);
  assert.notEqual(v4, (await sha256Hex("203.0.113.9")).slice(0, 32), "not a plain, brute-forceable hash of the IP");
  assert.equal(await requestNetworkHash(from("203.0.113.9"), {}), (await sha256Hex("203.0.113.9")).slice(0, 32));

  const [ipHour, ipDay] = await publicCheckQuotaChecks(a, "site.example");
  const [otherHour] = await publicCheckQuotaChecks(b, "site.example");
  assert.equal(ipHour.bucket, otherHour.bucket);
  assert.match(ipDay.bucket, new RegExp(`${a}$`));
});

test("the free check describes its rate-limit keys as pseudonymous, not anonymous", async () => {
  const html = String(await checkHtml("https://seofixkit.com"));
  assert.match(html, /pseudonymous keys/);
  assert.doesNotMatch(html, /anonymous rate-limit/);
});
