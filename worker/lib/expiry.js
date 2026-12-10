import { emailButton } from "../../shared/email-layout.js";
import { escapeHtml } from "../../shared/html.js";
import { registrableDomain } from "../../shared/link-graph.js";
import { fetchPublicUrl, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { runBounded } from "./bounded.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { PAID_OWNER_SQL } from "./uptime.js";
import { deliverApiWebhooks } from "./webhooks.js";

const DAY_MS = 86_400_000;
const CHECK_EVERY_HOURS = 24;
const LOOKUP_FRESH_HOURS = 20;
const BOOTSTRAP_FRESH_DAYS = 7;
const CHECK_BATCH = 30;
const HOST_CONCURRENCY = 5;
const RDAP_TIMEOUT_MS = 10_000;
const CRT_TIMEOUT_MS = 20_000;
const TLS_TIMEOUT_MS = 10_000;
const DOMAIN_THRESHOLDS = [30, 14, 7, 1];
const CERT_THRESHOLDS = [14, 7, 1];
const IANA_DNS_BOOTSTRAP = "https://data.iana.org/rdap/dns.json";
const USER_AGENT = "SEOFixKitUptime/1.0 (+https://seofixkit.com/bot)";
const INK = "#0b0f0d";
const MUTED = "#6b6f6c";
const WARN = "#b54708";

/** @type {{ services: unknown[], fetchedAt: number } | null} */
let bootstrapMemo = null;

function resetExpiryCaches() {
  bootstrapMemo = null;
}

/** @param {string} value */
function isoOrNull(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const withZone = /[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw}Z`;
  const time = Date.parse(withZone);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** @param {any} body */
function rdapExpiration(body) {
  const events = Array.isArray(body?.events) ? body.events : [];
  const event = events.find((item) => String(item?.eventAction || "").toLowerCase() === "expiration");
  return event ? isoOrNull(event.eventDate) : null;
}

/** @param {unknown} services
 * @param {string} domain
 */
function rdapBaseFor(services, domain) {
  const labels = String(domain || "")
    .toLowerCase()
    .split(".");
  let best = "";
  let bestLength = 0;
  for (const service of Array.isArray(services) ? services : []) {
    const [suffixes, urls] = Array.isArray(service) ? service : [];
    for (const suffix of Array.isArray(suffixes) ? suffixes : []) {
      const parts = String(suffix).toLowerCase().split(".");
      if (parts.length <= bestLength || parts.length >= labels.length) continue;
      if (labels.slice(-parts.length).join(".") !== parts.join(".")) continue;
      const url = (Array.isArray(urls) ? urls : []).find(
        (item) => URL.canParse(String(item)) && new URL(String(item)).protocol === "https:"
      );
      if (!url) continue;
      best = String(url);
      bestLength = parts.length;
    }
  }
  return best ? best.replace(/\/*$/, "/") : "";
}

/** @param {any} env
 * @param {{ fetcher?: typeof fetch, now?: string }} options
 */
async function rdapServices(env, options = {}) {
  const now = Date.parse(options.now || new Date().toISOString());
  const freshFor = BOOTSTRAP_FRESH_DAYS * DAY_MS;
  if (bootstrapMemo && now - bootstrapMemo.fetchedAt < freshFor) return bootstrapMemo.services;
  const db = env.WAITLIST_DB;
  const stored = await db
    .prepare("SELECT services_json, fetched_at FROM rdap_bootstrap WHERE id = 1")
    .first()
    .catch(() => null);
  const storedAt = Date.parse(stored?.fetched_at || "");
  if (stored && now - storedAt < freshFor) {
    try {
      bootstrapMemo = { services: JSON.parse(stored.services_json), fetchedAt: storedAt };
      return bootstrapMemo.services;
    } catch {
      bootstrapMemo = null;
    }
  }
  try {
    const { response } = await fetchPublicUrl(
      options.fetcher,
      IANA_DNS_BOOTSTRAP,
      {
        headers: { accept: "application/json", "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(RDAP_TIMEOUT_MS)
      },
      { maxRedirects: 2 }
    );
    if (!response.ok) throw new Error(`IANA bootstrap answered ${response.status}`);
    const body = await response.json();
    const services = Array.isArray(body?.services) ? body.services : [];
    if (!services.length) throw new Error("IANA bootstrap had no services");
    bootstrapMemo = { services, fetchedAt: now };
    await db
      .prepare(
        `INSERT INTO rdap_bootstrap (id, services_json, fetched_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET
          services_json = excluded.services_json, fetched_at = excluded.fetched_at`
      )
      .bind(JSON.stringify(services), new Date(now).toISOString())
      .run()
      .catch(() => {});
    return services;
  } catch (error) {
    console.error("RDAP bootstrap failed", error);
    if (stored) {
      try {
        return JSON.parse(stored.services_json);
      } catch {
        return [];
      }
    }
    return [];
  }
}

/** @param {any} env
 * @param {string} domain
 * @param {{ fetcher?: typeof fetch, now?: string }} options
 * @returns {Promise<{ status: "ok" | "unknown" | "failed", expiresAt: string | null }>}
 */
async function lookupDomainExpiry(env, domain, options = {}) {
  if (!domain) return { status: "unknown", expiresAt: null };
  const base = rdapBaseFor(await rdapServices(env, options), domain);
  if (!base) return { status: "unknown", expiresAt: null };
  try {
    const { response } = await fetchPublicUrl(
      options.fetcher,
      `${base}domain/${encodeURIComponent(domain)}`,
      {
        headers: { accept: "application/rdap+json, application/json", "user-agent": USER_AGENT },
        signal: AbortSignal.timeout(RDAP_TIMEOUT_MS)
      },
      { maxRedirects: 3 }
    );
    if (response.status === 404) return { status: "unknown", expiresAt: null };
    if (!response.ok) return { status: "failed", expiresAt: null };
    const expiresAt = rdapExpiration(await response.json());
    return expiresAt ? { status: "ok", expiresAt } : { status: "unknown", expiresAt: null };
  } catch {
    return { status: "failed", expiresAt: null };
  }
}

/** @param {string} name
 * @param {string} host
 */
function certNameCovers(name, host) {
  const pattern = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/\.$/, "");
  const target = String(host || "")
    .toLowerCase()
    .replace(/\.$/, "");
  if (!pattern || !target) return false;
  if (pattern === target) return true;
  if (!pattern.startsWith("*.")) return false;
  const dot = target.indexOf(".");
  return dot > 0 && target.slice(dot + 1) === pattern.slice(2);
}

/** @param {any[]} entries
 * @param {string} host
 * @param {string} now
 */
function newestCertExpiry(entries, host, now) {
  const nowMs = Date.parse(now);
  let newest = null;
  for (const entry of Array.isArray(entries) ? entries : []) {
    const names = `${entry?.common_name || ""}\n${entry?.name_value || ""}`.split(/\s+/);
    if (!names.some((name) => certNameCovers(name, host))) continue;
    const notAfter = isoOrNull(entry?.not_after);
    if (!notAfter || Date.parse(notAfter) <= nowMs) continue;
    if (!newest || notAfter > newest) newest = notAfter;
  }
  return newest;
}

/** @param {string} host */
function certQueries(host) {
  const queries = [host];
  const dot = host.indexOf(".");
  const parent = dot > 0 ? host.slice(dot + 1) : "";
  if (parent.includes(".")) queries.push(`*.${parent}`);
  return queries;
}

/** @param {string} host
 * @param {{ fetcher?: typeof fetch, now?: string }} options
 * @returns {Promise<{ status: "ok" | "unknown" | "failed", expiresAt: string | null }>}
 */
async function lookupCertExpiry(host, options = {}) {
  const now = options.now || new Date().toISOString();
  const entries = [];
  for (const query of certQueries(host)) {
    try {
      const url = `https://crt.sh/?q=${encodeURIComponent(query)}&output=json&exclude=expired&deduplicate=Y`;
      const { response } = await fetchPublicUrl(
        options.fetcher,
        url,
        {
          headers: { accept: "application/json", "user-agent": USER_AGENT },
          signal: AbortSignal.timeout(CRT_TIMEOUT_MS)
        },
        { maxRedirects: 0 }
      );
      if (!response.ok) return { status: "failed", expiresAt: null };
      const body = await response.json();
      if (Array.isArray(body)) entries.push(...body);
    } catch {
      return { status: "failed", expiresAt: null };
    }
  }
  const expiresAt = newestCertExpiry(entries, host, now);
  return expiresAt ? { status: "ok", expiresAt } : { status: "unknown", expiresAt: null };
}

/** @param {string} host
 * @param {{ fetcher?: typeof fetch, privateAddressResolver?: (host: string) => Promise<boolean> }} options
 */
async function servesHttps(host, options = {}) {
  try {
    const { response } = await fetchPublicUrl(
      options.fetcher,
      `https://${host}/`,
      {
        method: "GET",
        headers: { "user-agent": USER_AGENT, accept: "text/html,*/*" },
        signal: AbortSignal.timeout(TLS_TIMEOUT_MS)
      },
      { maxRedirects: 0, privateAddressResolver: options.privateAddressResolver || resolvesToPrivateAddress }
    );
    response.body?.cancel?.().catch?.(() => {});
    return true;
  } catch {
    return false;
  }
}

/** @param {string | null} previous
 * @param {string} now
 */
const stillFuture = (previous, now) => (previous && Date.parse(previous) > Date.parse(now) ? previous : null);

/** @param {any} env
 * @param {string} host
 * @param {{ fetcher?: typeof fetch, privateAddressResolver?: (host: string) => Promise<boolean>, now?: string }} options
 */
async function lookupHost(env, host, options = {}) {
  const now = options.now || new Date().toISOString();
  const db = env.WAITLIST_DB;
  const cached = await db.prepare("SELECT * FROM expiry_lookups WHERE host = ? LIMIT 1").bind(host).first();
  if (cached && Date.parse(now) - Date.parse(cached.checked_at) < LOOKUP_FRESH_HOURS * 3_600_000) return cached;
  const domain = registrableDomain(host);
  const [domainResult, certResult, https] = await Promise.all([
    lookupDomainExpiry(env, domain, { ...options, now }),
    lookupCertExpiry(host, { ...options, now }),
    servesHttps(host, options)
  ]);
  const row = {
    host,
    domain,
    domain_expires_at:
      domainResult.status === "ok"
        ? domainResult.expiresAt
        : domainResult.status === "failed"
          ? cached?.domain_expires_at || null
          : null,
    domain_checked_at: domainResult.status === "failed" ? cached?.domain_checked_at || null : now,
    cert_expires_at:
      certResult.status === "ok"
        ? certResult.expiresAt
        : certResult.status === "failed"
          ? stillFuture(cached?.cert_expires_at || null, now)
          : null,
    cert_status: https ? "https" : "no_https",
    cert_checked_at: certResult.status === "failed" ? cached?.cert_checked_at || null : now,
    checked_at: now
  };
  await db
    .prepare(
      `INSERT INTO expiry_lookups (host, domain, domain_expires_at, domain_checked_at, cert_expires_at, cert_status,
        cert_checked_at, checked_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(host) DO UPDATE SET domain =
        excluded.domain, domain_expires_at = excluded.domain_expires_at, domain_checked_at = excluded.domain_checked_at,
        cert_expires_at = excluded.cert_expires_at, cert_status = excluded.cert_status, cert_checked_at =
        excluded.cert_checked_at, checked_at = excluded.checked_at`
    )
    .bind(
      row.host,
      row.domain,
      row.domain_expires_at,
      row.domain_checked_at,
      row.cert_expires_at,
      row.cert_status,
      row.cert_checked_at,
      row.checked_at
    )
    .run();
  return row;
}

/** @param {string | null} expiresAt
 * @param {string} now
 */
function daysLeft(expiresAt, now) {
  if (!expiresAt) return null;
  return Math.floor((Date.parse(expiresAt) - Date.parse(now)) / DAY_MS);
}

/** @param {{ expiresAt: string | null, alerted: number | null, thresholds: number[], now: string, canAlert?: boolean }} input
 * @returns {{ alert: number | null, alerted: number | null, days: number | null }}
 */
function thresholdStep({ expiresAt, alerted, thresholds, now, canAlert = true }) {
  const days = daysLeft(expiresAt, now);
  if (days === null) return { alert: null, alerted, days };
  if (days > Math.max(...thresholds)) return { alert: null, alerted: null, days };
  const level = Math.min(...thresholds.filter((threshold) => days <= threshold));
  if (!canAlert || (alerted !== null && alerted !== undefined && level >= alerted))
    return { alert: null, alerted, days };
  return { alert: level, alerted: level, days };
}

/** @param {number} days */
function whenText(days) {
  if (days < 0) return "has expired";
  if (days === 0) return "expires today";
  return `expires in ${days} day${days === 1 ? "" : "s"}`;
}

function buildExpiryEmail({ kind, host, domain, expiresAt, days, appOrigin, unsubscribeUrl }) {
  const date = String(expiresAt).slice(0, 10);
  const domainKind = kind === "domain";
  const subject = domainKind ? `${domain} ${whenText(days)}` : `SSL certificate for ${host} ${whenText(days)}`;
  const headline = domainKind
    ? `Your domain ${domain} ${whenText(days)} (${date}).`
    : `The SSL certificate for ${host} ${whenText(days)} (${date}) and we found no renewed one.`;
  const next = domainKind
    ? "Renew it with your domain registrar, or check that auto-renew is on and the card on file still works. If the domain lapses, the site goes offline and search rankings drop."
    : "Ask your host or whoever set up HTTPS to renew it. Visitors and search engines see a warning page once it expires.";
  const sitesUrl = `${appOrigin}/beta/sites`;
  const why = "You get this because scheduled checks are on for this site.";
  const label = domainKind ? "Domain expiring" : "Certificate expiring";
  const html = [
    `<p style="color:${WARN};font-size:12px;font-weight:650;letter-spacing:0.04em;margin:0 0 8px;text-transform:uppercase">${label}</p>`,
    `<p style="color:${INK};font-size:20px;font-weight:650;letter-spacing:-0.015em;line-height:28px;margin:0 0 12px">${escapeHtml(headline)}</p>`,
    `<p style="color:${INK};font-size:14px;line-height:21px;margin:0 0 4px">${escapeHtml(next)}</p>`,
    emailButton(sitesUrl, "See your sites"),
    `<p style="color:${MUTED};font-size:12px;line-height:18px;margin:16px 0 0">${escapeHtml(why)}` +
      ` <a href="${escapeHtml(unsubscribeUrl)}" style="color:${MUTED};text-decoration:underline">Stop audit emails</a>.` +
      "</p>"
  ].join("");
  const text = [
    headline,
    "",
    next,
    "",
    `Your sites: ${sitesUrl}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: headline, tag: domainKind ? "expiry-domain" : "expiry-cert" };
}

async function sendExpiryEmail(env, schedule, details) {
  if (!env.EMAIL || !emailSender(env)) return "skipped";
  try {
    const preferences = await emailPreferencesFor(env, schedule.owner_email);
    if (!preferences?.auditEmails) return "skipped";
    const unsubscribeUrl = `${details.appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildExpiryEmail({ ...details, host: schedule.target_host, unsubscribeUrl });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
    return "sent";
  } catch (error) {
    console.error("Expiry email failed", error);
    return "failed";
  }
}

async function notifyExpiry(env, schedule, details) {
  const sent = await sendExpiryEmail(env, schedule, details);
  await deliverApiWebhooks(env, schedule.owner_email, "site.expiring", {
    site: { url: schedule.target_url, host: schedule.target_host },
    kind: details.kind === "domain" ? "domain" : "certificate",
    domain: details.domain,
    expires_at: details.expiresAt,
    days_left: details.days,
    threshold_days: details.threshold
  }).catch((error) => console.error("Expiry webhook failed", error));
  return sent;
}

async function checkScheduleExpiry(env, schedule, lookup, now, appOrigin) {
  const base = { domain: lookup.domain, appOrigin };
  const domainStep = thresholdStep({
    expiresAt: lookup.domain_expires_at,
    alerted: schedule.domain_alerted_days ?? null,
    thresholds: DOMAIN_THRESHOLDS,
    now
  });
  const certStep = thresholdStep({
    expiresAt: lookup.cert_expires_at,
    alerted: schedule.cert_alerted_days ?? null,
    thresholds: CERT_THRESHOLDS,
    now,
    canAlert: lookup.cert_status === "https" || /^https:/i.test(schedule.target_url || "")
  });
  let domainAlerted = domainStep.alerted;
  let certAlerted = certStep.alerted;
  if (domainStep.alert !== null) {
    const sent = await notifyExpiry(env, schedule, {
      ...base,
      kind: "domain",
      expiresAt: lookup.domain_expires_at,
      days: domainStep.days,
      threshold: domainStep.alert
    });
    if (sent === "failed") domainAlerted = schedule.domain_alerted_days ?? null;
  }
  if (certStep.alert !== null) {
    const sent = await notifyExpiry(env, schedule, {
      ...base,
      kind: "cert",
      expiresAt: lookup.cert_expires_at,
      days: certStep.days,
      threshold: certStep.alert
    });
    if (sent === "failed") certAlerted = schedule.cert_alerted_days ?? null;
  }
  await env.WAITLIST_DB.prepare(
    `UPDATE audit_schedules SET domain_expires_at = ?, cert_expires_at = ?, expiry_checked_at = ?, domain_alerted_days =
      ?, cert_alerted_days = ? WHERE id = ? AND status = 'active'`
  )
    .bind(lookup.domain_expires_at, lookup.cert_expires_at, now, domainAlerted, certAlerted, schedule.id)
    .run();
  return [domainStep.alert !== null ? "domain" : "", certStep.alert !== null ? "cert" : ""].filter(Boolean);
}

/** @param {any} env
 * @param {{ now?: string, fetcher?: typeof fetch, privateAddressResolver?: (host: string) => Promise<boolean> }} [options]
 */
async function runExpiryChecks(env, options = {}) {
  const now = options.now || new Date().toISOString();
  const cutoff = new Date(Date.parse(now) - CHECK_EVERY_HOURS * 3_600_000 + 15 * 60_000).toISOString();
  const appOrigin = env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com";
  const rows = await env.WAITLIST_DB.prepare(
    `SELECT * FROM audit_schedules WHERE status = 'active' AND (expiry_checked_at IS NULL OR expiry_checked_at <= ?) AND
      ${PAID_OWNER_SQL("audit_schedules.owner_email")} ORDER BY expiry_checked_at IS NOT NULL, expiry_checked_at ASC
      LIMIT ?`
  )
    .bind(cutoff, CHECK_BATCH)
    .all();
  const due = rows.results.filter((row) => row.target_host);
  const hosts = [...new Set(due.map((row) => String(row.target_host).toLowerCase()))];
  const lookups = new Map();
  await runBounded(hosts, HOST_CONCURRENCY, async (host) => {
    lookups.set(host, await lookupHost(env, host, { ...options, now }).catch(() => null));
  });
  const outcomes = [];
  for (const schedule of due) {
    const lookup = lookups.get(String(schedule.target_host).toLowerCase());
    if (!lookup) {
      await env.WAITLIST_DB.prepare("UPDATE audit_schedules SET expiry_checked_at = ? WHERE id = ?")
        .bind(now, schedule.id)
        .run();
      outcomes.push("error");
      continue;
    }
    outcomes.push(...(await checkScheduleExpiry(env, schedule, lookup, now, appOrigin)));
  }
  return outcomes;
}

export {
  CERT_THRESHOLDS,
  DOMAIN_THRESHOLDS,
  buildExpiryEmail,
  certNameCovers,
  lookupCertExpiry,
  lookupDomainExpiry,
  newestCertExpiry,
  rdapBaseFor,
  rdapExpiration,
  resetExpiryCaches,
  runExpiryChecks,
  thresholdStep
};
