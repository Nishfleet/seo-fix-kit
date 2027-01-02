import { CRAWLER_ENGINES } from "./crawl-referral.js";
import { AI_CRAWLERS } from "./robots-access.js";
import { forCount } from "./for-count.js";

export const POLICY_MIN_CRAWLS = 200;
export const WORTH_IT_RATIO = 200;
export const COSTLY_RATIO = 1000;

/** @type {Record<string, string | undefined>} */
const ENGINES = {
  ...CRAWLER_ENGINES,
  "Google-Extended": "Gemini",
  "Applebot-Extended": "Apple Intelligence",
  Amazonbot: "Amazon",
  DuckAssistBot: "DuckDuckGo"
};
const USER_FETCHERS = new Set([
  "ChatGPT-User",
  "Claude-User",
  "Perplexity-User",
  "MistralAI-User",
  "Google-Agent",
  "Amzn-User"
]);

/** @typedef {"allow" | "allow_watch" | "charge" | "block"} PolicyAction */

/** @type {Record<PolicyAction, string>} */
const ACTIONS = {
  allow: "Allow",
  allow_watch: "Allow, watch",
  charge: "Charge",
  block: "Block training"
};

/** @param {{ crawlers?: Array<{ crawler: string, hits: number }>, crawlToVisit?: { engines?: Array<{ engine: string, crawls: number, visits: number, ratio: number | null }> } | null, access?: { blockedAnswerBots?: { agent: string }[], blockedTrainingBots?: { agent: string }[] } | null, onCloudflare?: boolean }} [input] */
export function aiAccessPolicy({ crawlers = [], crawlToVisit = null, access = null, onCloudflare = false } = {}) {
  const hits = new Map(crawlers.map((row) => [row.crawler, Number(row.hits) || 0]));
  const engines = new Map((crawlToVisit?.engines || []).map((row) => [row.engine, row]));
  const blockedNow = new Set(
    [...(access?.blockedAnswerBots || []), ...(access?.blockedTrainingBots || [])].map((bot) => bot.agent)
  );
  const rows = AI_CRAWLERS.map((bot) => {
    const engine = ENGINES[bot.agent] || bot.product;
    const value = engines.get(engine) || null;
    const crawls = hits.get(bot.agent) || 0;
    const kind = USER_FETCHERS.has(bot.agent) ? "user" : bot.purpose === "training" ? "training" : "search";
    const visits = value?.visits || 0;
    const ratio = value?.ratio ?? null;
    /** @type {PolicyAction} */
    let action = "allow";
    let reason;
    if (kind === "user") {
      reason = "A person asked this assistant about your page just now. Blocking it hides you from that person.";
    } else if (kind === "search") {
      if (crawls >= POLICY_MIN_CRAWLS && !visits) {
        action = "allow_watch";
        reason = `${crawls.toLocaleString("en-US")} crawls and no visits yet. Its answers can still name you, so keep it and look again next month.`;
      } else reason = "It fetches pages to answer and cite them, which is how AI answers send visitors.";
    } else if (crawls < POLICY_MIN_CRAWLS) {
      reason = "Too few crawls to matter either way.";
    } else if (visits && ratio !== null && ratio <= WORTH_IT_RATIO) {
      reason = forCount(
        ratio,
        `${engine} sends a visit for every 1 crawl, and training keeps its model aware of you.`,
        `${engine} sends a visit for every ${ratio} crawls, and training keeps its model aware of you.`
      );
    } else if (!visits || (ratio !== null && ratio > COSTLY_RATIO)) {
      action = onCloudflare ? "charge" : "block";
      reason = visits
        ? `${/** @type {number} the branch test above saw a ratio when there are visits */ (ratio).toLocaleString("en-US")} crawls for each visit ${engine} sends back.`
        : `${crawls.toLocaleString("en-US")} crawls and not one visit back from ${engine}.`;
    } else {
      action = "allow_watch";
      reason = `${/** @type {number} crawlToVisit sets a ratio whenever an engine has visits */ (ratio).toLocaleString("en-US")} crawls per visit: costly but still sending people.`;
    }
    return {
      agent: bot.agent,
      product: bot.product,
      engine,
      kind,
      crawls,
      visits,
      ratio,
      blockedNow: blockedNow.has(bot.agent),
      action,
      label: ACTIONS[action],
      reason
    };
  });
  const changes = rows.filter(
    (row) =>
      (row.blockedNow && (row.action === "allow" || row.action === "allow_watch")) ||
      (!row.blockedNow && (row.action === "block" || row.action === "charge"))
  );
  const training = rows.filter((row) => row.kind === "training" && (row.action === "block" || row.action === "charge"));
  return {
    rows,
    changes: changes.map((row) => row.agent),
    seen: rows.filter((row) => row.crawls > 0).length,
    robotsTxt: policyRobotsTxt(rows),
    contentSignal: `Content-Signal: search=yes, ai-input=yes, ai-train=${training.length ? "no" : "yes"}`,
    payPerCrawl: onCloudflare ? rows.filter((row) => row.action === "charge").map((row) => row.agent) : []
  };
}

/** @param {{ agent: string, action: string }[]} [rows] */
export function policyRobotsTxt(rows = []) {
  const allow = rows.filter((row) => row.action === "allow" || row.action === "allow_watch").map((row) => row.agent);
  const block = rows.filter((row) => row.action === "block").map((row) => row.agent);
  const lines = [];
  if (allow.length) lines.push(...allow.map((agent) => `User-agent: ${agent}`), "Allow: /", "");
  if (block.length) lines.push(...block.map((agent) => `User-agent: ${agent}`), "Disallow: /", "");
  return lines.join("\n").trim();
}

const OWN_CONTENT_SIGNAL = "Content-Signal: search=yes, ai-input=yes, ai-train=no";

/** @param {string} origin */
export function ownRobotsTxt(origin) {
  const rows = AI_CRAWLERS.map((bot) => ({ agent: bot.agent, action: bot.purpose === "training" ? "block" : "allow" }));
  const groups = policyRobotsTxt(rows).replace(/^((?:Allow|Disallow): .*)$/gm, `${OWN_CONTENT_SIGNAL}\n$1`);
  return ["User-agent: *", OWN_CONTENT_SIGNAL, "Allow: /", "", groups, "", `Sitemap: ${origin}/sitemap.xml`, ""].join(
    "\n"
  );
}
