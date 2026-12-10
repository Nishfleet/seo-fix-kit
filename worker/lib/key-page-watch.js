import { extractStaticFacts } from "../../shared/audit-engine.js";
import {
  emailButton,
  emailDetails,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailList,
  emailText
} from "../../shared/email-layout.js";
import { KEY_PAGE_CADENCE, keyPageSnapshot, keyPageUrls } from "../../shared/key-page-watch.js";
import { buildPageChanges } from "../../shared/page-changes.js";
import { indexabilityOf, robotsRules } from "../../shared/site-audit-rules.js";
import { fetchPublicUrl, resolvesToPrivateAddress } from "../../shared/url-safety.js";
import { emailPreferencesFor } from "./audit-emails.js";
import { runBounded } from "./bounded.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { hydrateReportRow } from "./report-data.js";
import { parseJson } from "./text.js";
import { deliverApiWebhooks } from "./webhooks.js";

const BATCH = 20;
const MAX_BATCHES_PER_TICK = 3;
const SITE_CONCURRENCY = 4;
const PAGE_CONCURRENCY = 3;
const TIMEOUT_MS = 10_000;
const MAX_HTML_BYTES = 1_500_000;
const USER_AGENT = "SEOFixKit/1.0 (+https://seofixkit.com/bot; key page monitor)";

const ENTITLED = (offer) =>
  `EXISTS (SELECT 1 FROM offer_entitlements e WHERE e.owner_email = s.owner_email AND e.offer_key = '${offer}' AND e.status = 'active' AND e.revoked_at IS NULL)`;

async function readBody(response) {
  const reader = response.body?.getReader?.();
  if (!reader) return "";
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    chunks.push(value);
    if (size >= MAX_HTML_BYTES) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function fetchPage(url, deps) {
  try {
    const { response, finalUrl, redirectChain } = await fetchPublicUrl(
      deps.fetcher,
      url,
      {
        headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml" },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      },
      { privateAddressResolver: deps.privateAddressResolver }
    );
    const type = response.headers.get("content-type") || "";
    const html = /html/i.test(type) ? await readBody(response) : (response.body?.cancel?.().catch?.(() => {}), "");
    return {
      url,
      finalUrl,
      status: response.status,
      redirected: redirectChain.length > 0,
      isHtml: /html/i.test(type) || response.status >= 400,
      headers: { "x-robots-tag": response.headers.get("x-robots-tag") || "" },
      static: extractStaticFacts(html, finalUrl, { status: response.status })
    };
  } catch (error) {
    if (/private|internal/i.test(String(error?.message || ""))) return null;
    return { url, finalUrl: url, status: 0, redirected: false, isHtml: true, headers: {}, static: {} };
  }
}

async function robotsFor(origin, deps) {
  try {
    const url = `${origin}/robots.txt`;
    const { response } = await fetchPublicUrl(
      deps.fetcher,
      url,
      { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) },
      { privateAddressResolver: deps.privateAddressResolver }
    );
    return { ok: response.ok, url, body: response.ok ? await response.text() : "" };
  } catch {
    return null;
  }
}

async function snapshotPages(urls, deps) {
  const origin = new URL(urls[0]).origin;
  const [rules, pages] = await Promise.all([
    robotsFor(origin, deps).then(robotsRules),
    runBounded(urls, PAGE_CONCURRENCY, (url) => fetchPage(url, deps))
  ]);
  return pages.filter(Boolean).map((page) => keyPageSnapshot({ ...page, indexability: indexabilityOf(page, rules) }));
}

async function keyUrlsFor(env, schedule, stored) {
  if (stored?.urls?.length && stored.reportId === (schedule.last_report_id || "")) return stored.urls;
  let reportPages = [];
  if (schedule.last_report_id) {
    const row = await env.WAITLIST_DB.prepare(`SELECT id, report_json FROM audit_reports WHERE id = ? LIMIT 1`)
      .bind(schedule.last_report_id)
      .first();
    const report = parseJson((await hydrateReportRow(env, row))?.report_json, null);
    reportPages = report?.pages || [];
  }
  return keyPageUrls(schedule.target_url, reportPages);
}

export function buildKeyPageEmail({ host, changes, cadence, appOrigin, unsubscribeUrl }) {
  const count = changes.criticalCount;
  const subject =
    count === 1
      ? `${host}: ${changes.critical[0].title}`
      : `${host}: ${count} key pages changed in a way that hurts search`;
  const lines = changes.critical
    .slice(0, 8)
    .map((item) => `${item.title} (was ${item.before || "fine"}, now ${item.after || "missing"})`);
  const sitesUrl = `${appOrigin}/beta/sites`;
  const why = `You get this because we check this site's key pages ${cadence}.`;
  const html = [
    emailEyebrow("Key page alert", "bad"),
    emailHeading(subject),
    emailText(
      "We found this on the live site just now, so search engines may see it on their next visit. Fix it soon, or tell us it was on purpose by ignoring it in your next report."
    ),
    emailList(lines.map((line) => line.replace(/[<>&]/g, ""))),
    emailDetails([["Checked", new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC"]]),
    emailButton(sitesUrl, "See your sites"),
    emailFootnote(why, { unsubscribeUrl, unsubscribeLabel: "Stop audit emails" })
  ].join("");
  const text = [
    subject,
    "",
    ...lines.map((line) => `- ${line}`),
    "",
    `Your sites: ${sitesUrl}`,
    "",
    why,
    `Stop audit emails: ${unsubscribeUrl}`
  ].join("\n");
  return { subject, html, text, preheader: lines[0] || subject, tag: "key-page-alert" };
}

async function alertOwner(env, schedule, changes, cadence, appOrigin) {
  await deliverApiWebhooks(env, schedule.owner_email, "page.critical_change", {
    source: "key_page_watch",
    url: schedule.target_url,
    site: schedule.target_host,
    critical: changes.critical,
    critical_count: changes.criticalCount
  }).catch((error) => console.error("Key page webhook failed", error));
  if (!env.EMAIL || !emailSender(env)) return;
  try {
    const preferences = await emailPreferencesFor(env, schedule.owner_email);
    if (!preferences?.auditEmails) return;
    const unsubscribeUrl = `${appOrigin}/email/unsubscribe/${preferences.unsubscribeToken}`;
    const message = buildKeyPageEmail({ host: schedule.target_host, changes, cadence, appOrigin, unsubscribeUrl });
    await sendWorkerEmail(env, { to: preferences.ownerEmail, ...message, unsubscribeUrl });
  } catch (error) {
    console.error("Key page email failed", error);
  }
}

export async function checkKeyPages(env, schedule, now, deps) {
  const stored = parseJson(schedule.key_pages_json, null);
  const urls = await keyUrlsFor(env, schedule, stored);
  if (!urls.length) return "skipped";
  let pages = await snapshotPages(urls, deps);
  let changes = stored?.pages?.length ? buildPageChanges({ pages }, { pages: stored.pages }) : null;
  if (changes?.criticalCount) {
    const confirmUrls = new Set(changes.critical.map((item) => item.pageUrl));
    const again = await snapshotPages(
      urls.filter((url) => pages.some((page) => page.url === url && confirmUrls.has(page.finalUrl || page.url))),
      deps
    );
    const byUrl = new Map(again.map((page) => [page.url, page]));
    pages = pages.map((page) => byUrl.get(page.url) || page);
    changes = buildPageChanges({ pages }, { pages: stored.pages });
  }
  const critical = Number(changes?.criticalCount || 0) > 0;
  await env.WAITLIST_DB.prepare(
    `UPDATE audit_schedules SET key_pages_checked_at = ?, key_pages_json = ?,
      key_pages_change_at = CASE WHEN ? THEN ? ELSE key_pages_change_at END,
      key_pages_change_json = CASE WHEN ? THEN ? ELSE key_pages_change_json END
     WHERE id = ? AND status = 'active'`
  )
    .bind(
      now,
      JSON.stringify({ reportId: schedule.last_report_id || "", urls, pages }),
      critical ? 1 : 0,
      now,
      critical ? 1 : 0,
      critical ? JSON.stringify({ critical: changes.critical, criticalCount: changes.criticalCount }) : null,
      schedule.id
    )
    .run();
  if (!critical) return stored ? "unchanged" : "baseline";
  const cadence = KEY_PAGE_CADENCE[schedule.agency ? "agency" : "pro"].label;
  await alertOwner(env, schedule, changes, cadence, deps.appOrigin);
  return "alerted";
}

export async function runKeyPageWatch(env, deps = {}) {
  if (String(env.SEOFIXKIT_KEY_PAGE_WATCH || "").toLowerCase() === "false") return [];
  const nowMs = deps.now?.() ?? Date.now();
  const now = new Date(nowMs).toISOString();
  const cutoff = (minutes) => new Date(nowMs - minutes * 60_000).toISOString();
  const context = {
    fetcher: deps.fetcher,
    privateAddressResolver: "privateAddressResolver" in deps ? deps.privateAddressResolver : resolvesToPrivateAddress,
    appOrigin: env.SEOFIXKIT_APP_ORIGIN || "https://seofixkit.com"
  };
  const outcomes = [];
  for (let batch = 0; batch < MAX_BATCHES_PER_TICK; batch += 1) {
    const rows = await env.WAITLIST_DB.prepare(
      `SELECT s.*, ${ENTITLED("agency_workspace")} AS agency FROM audit_schedules s
       WHERE s.status = 'active' AND (${ENTITLED("agency_workspace")} OR ${ENTITLED("proof_monitoring")})
         AND (s.key_pages_checked_at IS NULL OR s.key_pages_checked_at <= CASE WHEN ${ENTITLED("agency_workspace")} THEN ? ELSE ? END)
       ORDER BY s.key_pages_checked_at IS NOT NULL, s.key_pages_checked_at ASC LIMIT ?`
    )
      .bind(cutoff(KEY_PAGE_CADENCE.agency.minutes), cutoff(KEY_PAGE_CADENCE.pro.minutes), BATCH)
      .all();
    const due = rows.results;
    if (!due.length) break;
    outcomes.push(
      ...(await runBounded(due, SITE_CONCURRENCY, (schedule) =>
        checkKeyPages(env, schedule, now, context).catch(async (error) => {
          console.error("Key page check failed", schedule.id, error);
          await env.WAITLIST_DB.prepare(`UPDATE audit_schedules SET key_pages_checked_at = ? WHERE id = ?`)
            .bind(now, schedule.id)
            .run()
            .catch(() => {});
          return "error";
        })
      ))
    );
    if (due.length < BATCH) break;
  }
  return outcomes;
}
