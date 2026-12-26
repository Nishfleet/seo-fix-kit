import { registrableDomain } from "./link-graph.js";

/** @typedef {{ error?: unknown, citedHosts?: string[] | null, provider: string }} AnswerSample */

/** @type {[RegExp, string][]} */
const HOMOGLYPHS = [
  [/rn/g, "m"],
  [/vv/g, "w"],
  [/0/g, "o"],
  [/1/g, "l"],
  [/3/g, "e"],
  [/5/g, "s"],
  [/\$/g, "s"]
];

const WORDS =
  /(review|reviews|login|support|help|official|deals|coupon|coupons|discount|promo|shop|store|app|online|scam|vs|alternative|alternatives|pricing|free|download)/;

/** @param {string} domain */
function label(domain) {
  return String(domain || "").split(".")[0];
}

/** @param {string} value */
function normalize(value) {
  let text = String(value || "").toLowerCase();
  for (const [pattern, swap] of HOMOGLYPHS) text = text.replace(pattern, swap);
  return text.replace(/-/g, "");
}

/** @param {string} a @param {string} b */
export function editDistance(a, b) {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}

/** @param {string} brandHost @param {string} host */
export function lookalikeReason(brandHost, host) {
  const own = registrableDomain(`https://${brandHost}/`);
  const other = registrableDomain(`https://${host}/`);
  if (!own || !other || own === other) return null;
  const ownLabel = label(own);
  const otherLabel = label(other);
  if (ownLabel.length < 4) return null;
  if (otherLabel === ownLabel) return "same name, other ending";
  if (normalize(otherLabel) === normalize(ownLabel)) return "look-alike characters";
  const distance = editDistance(ownLabel, otherLabel);
  if (distance > 0 && distance <= (ownLabel.length >= 8 ? 2 : 1)) return "one or two letters off";
  const rest = otherLabel.replace(/-/g, "");
  if (rest.includes(ownLabel) && WORDS.test(rest.replace(ownLabel, ""))) return "your name plus another word";
  return null;
}

/** @param {string} brandHost @param {AnswerSample[]} [samples] @param {string[]} [skip] */
export function lookalikeDomains(brandHost, samples = [], skip = []) {
  const skipped = new Set(skip.map((host) => registrableDomain(`https://${host}/`)).filter(Boolean));
  /** @type {Map<string, { host: string, reason: string, answers: number, engines: Set<string> }>} */
  const counts = new Map();
  for (const sample of samples) {
    if (sample.error) continue;
    const seen = new Set();
    for (const host of sample.citedHosts || []) {
      const domain = registrableDomain(`https://${host}/`);
      if (!domain || seen.has(domain) || skipped.has(domain)) continue;
      seen.add(domain);
      const reason = lookalikeReason(brandHost, domain);
      if (!reason) continue;
      const row = counts.get(domain) || { host: domain, reason, answers: 0, engines: new Set() };
      row.answers += 1;
      row.engines.add(sample.provider);
      counts.set(domain, row);
    }
  }
  return [...counts.values()]
    .map((row) => ({ ...row, engines: [...row.engines].sort() }))
    .sort((a, b) => b.answers - a.answers || a.host.localeCompare(b.host))
    .slice(0, 10);
}
