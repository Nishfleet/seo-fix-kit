/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").EmailDns} EmailDns */
/** @typedef {{ id?: unknown, link?: string, metrics?: Record<string, unknown> }} Pin */

export const PINTEREST_TOP_PINS = 50;
const PIN_SIGNAL = /pinterest\.[a-z.]+\/|pinit\.js|data-pin-/i;

export function pinterestFacts(html = "", head = "") {
  return {
    verify: /<meta\b[^>]*name=["']p:domain_verify["'][^>]*>/i.test(head),
    signals: PIN_SIGNAL.test(String(html))
  };
}

/** @param {{ home?: AuditPage | null, emailDns?: EmailDns | null }} [input] */
export function pinterestClaimFindings({ home = null, emailDns = null } = {}) {
  const facts = home?.static?.pinterest;
  if (!facts?.signals || facts.verify || emailDns?.pinterest) return [];
  const dnsChecked = Boolean(emailDns?.ok);
  return [
    {
      type: "issue",
      severity: "notice",
      title: "Website not claimed on Pinterest",
      why: "The site links to Pinterest, but Pinterest can’t confirm you own it. Claiming the site adds your name and profile picture to every Pin from it, unlocks analytics for those Pins, and is required for catalogs and conversion tracking.",
      evidence: dnsChecked
        ? `No p:domain_verify meta tag on the homepage and no pinterest-site-verification TXT record on ${emailDns?.domain}.`
        : "No p:domain_verify meta tag on the homepage. The DNS records couldn’t be read, so a TXT claim may still exist.",
      fix: "In Pinterest, open Settings, Claimed accounts, Websites, Claim. Add the meta tag it gives you to the homepage <head>, or add the TXT record at your DNS host, then press Verify.",
      pageUrl: home?.url || "",
      workType: "technical",
      effort: "5-15 min"
    }
  ];
}

/** @param {string} url */
const pageKey = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/+$/, "") || "/"}`;
  } catch {
    return "";
  }
};

/** @param {Pin[]} [pins]
 * @param {string} [host] */
export function pinsByPage(pins = [], host = "") {
  const site = String(host || "")
    .replace(/^www\./, "")
    .toLowerCase();
  const pages = new Map();
  const best = new Map();
  let offSite = 0;
  for (const pin of pins) {
    const key = pageKey(pin.link || "");
    if (!key || !site || !(key.startsWith(`${site}/`) || key.split("/")[0].endsWith(`.${site}`))) {
      offSite += 1;
      continue;
    }
    const url = (() => {
      const parsed = new URL(pin.link || "");
      return `${parsed.origin}${parsed.pathname}`;
    })();
    const row = pages.get(key) || { url, pins: 0, impressions: 0, saves: 0, outboundClicks: 0, topPinId: "" };
    const metrics = pin.metrics || {};
    const saves = Number(metrics.SAVE || 0);
    if (!row.pins || saves > (best.get(key) ?? -1)) {
      best.set(key, saves);
      row.topPinId = String(pin.id || "");
    }
    row.pins += 1;
    row.impressions += Number(metrics.IMPRESSION || 0);
    row.saves += saves;
    row.outboundClicks += Number(metrics.OUTBOUND_CLICK || 0);
    pages.set(key, row);
  }
  return {
    pages: [...pages.values()].sort((a, b) => b.outboundClicks - a.outboundClicks || b.saves - a.saves),
    offSite
  };
}
