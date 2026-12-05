import { escapeHtml } from "./html.js";
import { TEASER_AREAS, teaserArea } from "./report-teaser.js";
import { brandHeader, fullHtml, metric, normalizeBrandingInput, withAbsoluteLogo } from "./white-label-report.js";

export const AUDIT_TEMPLATES = {
  store: {
    label: "Online store",
    description: "Product and category pages, product markup, speed and Google Shopping.",
    maxPages: 100,
    focusAreas: ["Structured data", "Search snippets", "Speed", "Indexing", "Google listings"]
  },
  local: {
    label: "Local business",
    description: "Business Profile, local markup, contact details and service pages.",
    maxPages: 10,
    focusAreas: ["Google listings", "Structured data", "Search snippets", "Page structure"]
  },
  saas: {
    label: "SaaS",
    description: "Feature and pricing pages, AI answers, AI crawler access and speed.",
    maxPages: 100,
    focusAreas: ["AI answers", "AI crawler access", "Search snippets", "Page structure", "Speed"]
  },
  publisher: {
    label: "Publisher",
    description: "Article indexing, article markup, page structure and speed at scale.",
    maxPages: 1000,
    focusAreas: ["Indexing", "Structured data", "Page structure", "Speed", "AI crawler access"]
  }
};

export const WIDGET_AREAS = TEASER_AREAS.filter((area) => area !== "Other");

export function auditTemplateKey(value) {
  const key = String(value || "").toLowerCase();
  return Object.hasOwn(AUDIT_TEMPLATES, key) ? key : "";
}

export function templateSummary(key, report = {}) {
  const template = AUDIT_TEMPLATES[auditTemplateKey(key)];
  if (!template) return null;
  const focus = new Set(template.focusAreas);
  const findings = (Array.isArray(report.findings) ? report.findings : []).filter(
    (finding) => finding?.severity && finding.severity !== "good"
  );
  return {
    key: auditTemplateKey(key),
    label: template.label,
    focusAreas: template.focusAreas,
    focusFindings: findings.filter((finding) => focus.has(teaserArea(finding.title))).length
  };
}

export function cleanWidgetAreas(value) {
  const list = Array.isArray(value) ? value : [];
  return WIDGET_AREAS.filter((area) => list.includes(area));
}

export function pickWidgetProblems(plan = [], areas = [], limit = 3) {
  const wanted = new Set(cleanWidgetAreas(areas));
  const seen = new Set();
  const picked = [];
  for (const item of Array.isArray(plan) ? plan : []) {
    if (!item?.title || seen.has(item.title)) continue;
    if (wanted.size && !wanted.has(teaserArea(item.title))) continue;
    seen.add(item.title);
    picked.push({ severity: item.severity, title: item.title, scoreGain: Number(item.scoreGain) || 0 });
    if (picked.length >= limit) break;
  }
  return picked;
}

export const MAX_PROSPECTS = 100;

const HOST_LIKE =
  /^(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::\d{2,5})?(?:[/?#][^\s]*)?$/i;

export function parseProspectList(input = "", limit = MAX_PROSPECTS) {
  const cells = String(input || "")
    .replace(/^\uFEFF/, "")
    .split(/[\r\n,;\t]+/)
    .map((cell) =>
      cell
        .trim()
        .replace(/^["']|["']$/g, "")
        .trim()
    )
    .filter(Boolean);
  const seen = new Set();
  const urls = [];
  let skipped = 0;
  let extra = 0;
  for (const cell of cells) {
    if (!HOST_LIKE.test(cell)) {
      if (/[./]/.test(cell)) skipped += 1;
      continue;
    }
    let url;
    try {
      url = new URL(/^https?:\/\//i.test(cell) ? cell : `https://${cell}`);
    } catch {
      skipped += 1;
      continue;
    }
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    if (seen.has(host)) continue;
    seen.add(host);
    if (urls.length >= limit) {
      extra += 1;
      continue;
    }
    urls.push({ host, url: `${url.protocol}//${url.host}${url.pathname === "/" ? "/" : url.pathname}` });
  }
  return { urls, skipped, extra };
}

export function prospectNeed({ score = 0, critical = 0, warnings = 0, notices = 0 } = {}) {
  const clamp = (value) => Math.max(0, Number(value) || 0);
  const gap = Math.min(100, clamp(100 - (Number(score) || 0)));
  const raw = gap * 0.6 + clamp(critical) * 8 + clamp(warnings) * 2 + clamp(notices) * 0.5;
  return Math.min(100, Math.round(raw));
}

export function rankProspects(rows = []) {
  const order = { done: 0, running: 1, queued: 2, failed: 3 };
  return [...rows].sort(
    (a, b) =>
      (order[a.status] ?? 4) - (order[b.status] ?? 4) ||
      (b.need || 0) - (a.need || 0) ||
      String(a.host).localeCompare(String(b.host))
  );
}

export function prospectsCsv(rows = []) {
  const cell = (value) => {
    const text = String(value ?? "");
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = ["rank", "site", "need", "score", "critical", "warnings", "notices", "top problems", "status"];
  const lines = rankProspects(rows).map((row, index) =>
    [
      index + 1,
      row.host,
      row.status === "done" ? row.need : "",
      row.score ?? "",
      row.critical,
      row.warnings,
      row.notices,
      (row.top || []).map((item) => item.title).join(" | "),
      row.status
    ]
      .map(cell)
      .join(",")
  );
  return `${[header.join(","), ...lines].join("\n")}\n`;
}

export const PROPOSAL_CURRENCIES = ["USD", "EUR", "GBP", "INR", "AUD", "CAD", "BRL", "SGD", "AED", "ZAR"];
export const PROPOSAL_BILLING = { once: "one-time", month: "per month" };

export function proposalItems(report = {}, titles = []) {
  const wanted = new Set((Array.isArray(titles) ? titles : []).map((title) => String(title)));
  const plan = Array.isArray(report.repairPlan) ? report.repairPlan : [];
  const seen = new Set();
  const items = [];
  for (const item of plan) {
    if (!item?.title || seen.has(item.title)) continue;
    if (wanted.size && !wanted.has(item.title)) continue;
    seen.add(item.title);
    items.push({
      title: String(item.title).slice(0, 200),
      fix: String(item.fix || "").slice(0, 600),
      severity: String(item.severity || "notice"),
      area: teaserArea(item.title),
      scoreGain: Math.max(0, Number(item.scoreGain) || 0)
    });
    if (items.length >= 30) break;
  }
  return items;
}

export function projectedScore(score, items = []) {
  const base = Math.max(0, Math.min(100, Number(score) || 0));
  return Math.min(100, Math.round(base + items.reduce((sum, item) => sum + (Number(item.scoreGain) || 0), 0)));
}

export function formatMoney(cents, currency = "USD") {
  const amount = Math.max(0, Number(cents) || 0) / 100;
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      maximumFractionDigits: amount % 1 ? 2 : 0
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

const PAGE_CSS = `<style>
  .scope { display: grid; gap: 10px; list-style: none; margin: 0; padding: 0; }
  .scope li { border: 1px solid var(--line); border-radius: 10px; padding: 14px 16px; }
  .scope strong { display: block; }
  .scope span { color: var(--muted); font-size: 13px; }
  .price { align-items: baseline; display: flex; flex-wrap: wrap; gap: 8px; }
  .price strong { font-size: 40px; letter-spacing: -0.02em; }
  .cta { align-items: center; background: var(--brand); border-radius: 8px; color: #fff; display: inline-flex; min-height: 46px; padding: 0 20px; }
  .portal-list { display: grid; gap: 10px; list-style: none; margin: 0; padding: 0; }
  .portal-list li { align-items: center; border: 1px solid var(--line); border-radius: 10px; display: flex; flex-wrap: wrap; gap: 12px; justify-content: space-between; padding: 14px 16px; }
  .portal-form { display: grid; gap: 10px; max-width: 420px; }
  .portal-form input { border: 1px solid var(--line); border-radius: 8px; min-height: 44px; padding: 0 12px; }
  .notice { background: var(--soft); border-radius: 10px; padding: 14px 16px; }
</style>`;

function page({ title, branding, origin, body }) {
  const brand = withAbsoluteLogo(normalizeBrandingInput(branding), origin);
  return fullHtml({
    title,
    branding: brand,
    body: `${PAGE_CSS}<main class="shell">${brandHeader(brand)}${body}</main>`
  });
}

export function proposalHtml({ proposal, branding = {}, origin = "" }) {
  const items = Array.isArray(proposal.items) ? proposal.items : [];
  const brand = normalizeBrandingInput(branding);
  const client = proposal.clientName || proposal.host;
  const booking = /^https:\/\//i.test(proposal.bookingUrl || "") ? proposal.bookingUrl : "";
  return page({
    title: `${proposal.title} for ${client}`,
    branding: brand,
    origin,
    body: `
    <section class="cover">
      <div>
        <p class="eyebrow">Proposal</p>
        <h1>${escapeHtml(proposal.title)}</h1>
        <p class="client-line">Prepared for ${escapeHtml(client)} by ${escapeHtml(brand.agencyName)}</p>
        ${proposal.note ? `<p>${escapeHtml(proposal.note)}</p>` : ""}
      </div>
      <aside class="score-card"><span>Score after the work</span><strong>${escapeHtml(String(proposal.projectedScore ?? proposal.score ?? 0))}</strong><small>/100</small></aside>
    </section>
    <section class="meta-grid" aria-label="Proposal summary">
      ${metric("Score today", `${proposal.score ?? 0}/100`)}
      ${metric("Fixes in scope", items.length)}
      ${metric("Critical", items.filter((item) => item.severity === "critical").length)}
      ${metric("Site", proposal.host)}
    </section>
    <section class="section">
      <div class="section-title"><p class="eyebrow">Scope</p><h2>What we will fix</h2></div>
      <ol class="scope">${items
        .map(
          (item) =>
            `<li><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.area)} · ${escapeHtml(item.severity)}${item.scoreGain ? ` · +${escapeHtml(String(item.scoreGain))} points` : ""}</span>${item.fix ? `<p>${escapeHtml(item.fix)}</p>` : ""}</li>`
        )
        .join("")}</ol>
    </section>
    <section class="section">
      <div class="section-title"><p class="eyebrow">Investment</p><h2>Price</h2></div>
      <p class="price"><strong>${escapeHtml(formatMoney(proposal.priceCents, proposal.currency))}</strong><span>${escapeHtml(PROPOSAL_BILLING[proposal.billing] || PROPOSAL_BILLING.once)}</span></p>
      <p>Every fix is checked by a fresh audit when the work is done, so you can see each one pass.</p>
      ${booking ? `<p class="actions"><a class="cta" href="${escapeHtml(booking)}" rel="noopener" target="_blank">Book a call</a></p>` : `<p class="muted">Reply to the email this proposal came with to go ahead.</p>`}
    </section>
    <footer>${escapeHtml(brand.footerText || `${brand.agencyName} · SEO proposal`)}</footer>`
  });
}

export function portalLoginHtml({ branding = {}, origin = "", action, sent = false, error = "" }) {
  const brand = normalizeBrandingInput(branding);
  return page({
    title: `${brand.agencyName} client portal`,
    branding: brand,
    origin,
    body: `
    <section class="section">
      <div class="section-title"><p class="eyebrow">Client portal</p><h2>Sign in to see your reports</h2></div>
      ${
        sent
          ? `<p class="notice">If that email has access, a sign-in link is on its way. It works for 15 minutes.</p>`
          : `<form class="portal-form" method="post" action="${escapeHtml(action)}">
        <label for="portal-email">Work email</label>
        <input id="portal-email" name="email" type="email" autocomplete="email" required />
        <button type="submit">Email me a sign-in link</button>
        ${error ? `<p class="error">${escapeHtml(error)}</p>` : ""}
      </form>`
      }
    </section>`
  });
}

export function portalHomeHtml({ branding = {}, origin = "", base, email, clients = [] }) {
  const brand = normalizeBrandingInput(branding);
  const sections = clients.map(
    (client) => `
    <section class="section">
      <div class="section-title"><p class="eyebrow">${escapeHtml(client.host)}</p><h2>${escapeHtml(client.name || client.host)}</h2></div>
      ${
        client.reports.length
          ? `<ul class="portal-list">${client.reports
              .map(
                (report) =>
                  `<li><span><strong>${escapeHtml(report.date)}</strong> · score ${escapeHtml(String(report.score ?? "–"))}/100</span><a href="${escapeHtml(`${base}/reports/${encodeURIComponent(report.id)}`)}">Open report</a></li>`
              )
              .join("")}</ul>`
          : `<p class="muted">No reports yet.</p>`
      }
      ${
        client.proposals.length
          ? `<h3>Proposals</h3><ul class="portal-list">${client.proposals
              .map(
                (proposal) =>
                  `<li><span>${escapeHtml(proposal.title)}</span><a href="${escapeHtml(`/p/${encodeURIComponent(proposal.id)}`)}">Open proposal</a></li>`
              )
              .join("")}</ul>`
          : ""
      }
    </section>`
  );
  return page({
    title: `${brand.agencyName} client portal`,
    branding: brand,
    origin,
    body: `
    <section class="cover"><div><p class="eyebrow">Client portal</p><h1>Your SEO reports</h1><p class="client-line">Signed in as ${escapeHtml(email)}</p></div></section>
    ${sections.join("") || `<section class="section"><p class="muted">Nothing has been shared with you yet.</p></section>`}
    <form method="post" action="${escapeHtml(`${base}/logout`)}" class="section"><button type="submit">Sign out</button></form>`
  });
}

export function portalMessageHtml({ branding = {}, origin = "", title, message }) {
  return page({
    title,
    branding,
    origin,
    body: `<section class="section"><div class="section-title"><h2>${escapeHtml(title)}</h2></div><p>${escapeHtml(message)}</p></section>`
  });
}

export const SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    wins: { type: "array", items: { type: "string" } },
    problems: { type: "array", items: { type: "string" } },
    nextSteps: { type: "array", items: { type: "string" } },
    labels: {
      type: "object",
      properties: {
        eyebrow: { type: "string" },
        wins: { type: "string" },
        problems: { type: "string" },
        nextSteps: { type: "string" }
      },
      required: ["eyebrow", "wins", "problems", "nextSteps"],
      additionalProperties: false
    }
  },
  required: ["headline", "wins", "problems", "nextSteps", "labels"],
  additionalProperties: false
};

export function summaryFacts(report = {}) {
  const plan = Array.isArray(report.repairPlan) ? report.repairPlan : [];
  const delta = report.reportDelta || {};
  const titles = (list) =>
    (Array.isArray(list) ? list : []).map((item) => String(item?.title || item || "")).filter(Boolean);
  return {
    site: report.url || "",
    score: Number(report.score) || 0,
    previousScore: delta.previous?.score ?? null,
    counts: {
      critical: Number(report.summary?.critical) || 0,
      warnings: Number(report.summary?.warnings) || 0,
      notices: Number(report.summary?.notices) || 0,
      pages: Number(report.summary?.pagesScanned) || 0
    },
    fixedSinceLastAudit: titles(delta.fixedIssues).slice(0, 10),
    newSinceLastAudit: titles(delta.newIssues).slice(0, 10),
    topFixes: plan.slice(0, 8).map((item) => ({
      title: item.title,
      severity: item.severity,
      scoreGain: Number(item.scoreGain) || 0
    })),
    scope: report.auditTemplate?.label || ""
  };
}

export function summaryPrompt(languageName, facts) {
  return [
    `Write a short SEO progress summary in ${languageName} for a business owner who is not technical. An agency sends it to its client.`,
    "Use only the facts in the JSON below. Never invent numbers, rankings, traffic or causes. If there was no earlier audit, say what the audit found instead of progress.",
    "headline: one plain sentence. wins: up to 3 short items, what is good or got better. problems: up to 3, the biggest issues in plain words. nextSteps: up to 3, what happens next, most valuable first.",
    "labels: the words for Summary, Wins, Problems and Next steps in that language.",
    "Keep URLs, brand names and technical identifiers unchanged.",
    "",
    JSON.stringify(facts)
  ].join("\n");
}

export function cleanSummary(value) {
  const text = (item, max = 300) =>
    String(item || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, max);
  const list = (items) =>
    Array.isArray(items)
      ? items
          .map((item) => text(item))
          .filter(Boolean)
          .slice(0, 3)
      : [];
  if (!value || typeof value !== "object" || !text(value.headline)) return null;
  const labels = value.labels || {};
  return {
    headline: text(value.headline),
    wins: list(value.wins),
    problems: list(value.problems),
    nextSteps: list(value.nextSteps),
    labels: {
      eyebrow: text(labels.eyebrow, 40) || "Summary",
      wins: text(labels.wins, 40) || "Wins",
      problems: text(labels.problems, 40) || "Problems",
      nextSteps: text(labels.nextSteps, 40) || "Next steps"
    }
  };
}

export function mergeWorkLog(entries = [], limit = 200) {
  return [...entries]
    .filter((entry) => entry?.at)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, limit);
}
