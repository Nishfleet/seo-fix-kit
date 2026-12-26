import { escapeHtml } from "../../../shared/html.js";
import { publicPlans } from "../../lib/plan-pricing.js";
import { VAT_INVOICE_LINE } from "../../../shared/pricing-flags.js";
import { FIX_PACK_RERUN_SENTENCE, OFFER_KEYS, PAID_AGENCY_LIMITS } from "../../../shared/offers.js";
import { trialTimeline } from "../../../shared/trial-timeline.js";
import { SUPPORT_REPLY_PROMISE } from "../../../shared/support-promise.js";
import { agencyBookingForm } from "../../../shared/agency-booking.js";
import { longDate, PROOF_LINK, publicProductPageHtml, serviceLd } from "./layout.js";
import { caseStudyBandHtml, customerQuotesHtml, QUOTES_STYLE } from "./proof.js";

/** @typedef {ReturnType<typeof publicPlans> & { backlinksOn?: boolean }} PublicPricing */
/** @typedef {{ label: string, all?: unknown, values?: (teaser: boolean) => Record<string, unknown>, on?: (pricing: PublicPricing) => boolean, tableOnly?: boolean }} PricingFeature */
/** @typedef {{ key: string, name: string, price: string, cadence: string, summary: string, short?: string, cta: { label: string, href: string }, badge?: string, earlyBird?: { endsLabel?: string, regularPrice: string, savePercent: number } | null, annual?: { price: string, perMonth?: string, [key: string]: unknown } | null, featured?: boolean, trialDays?: number }} PricingPlan A plan as publicPlans lists it */

/** @type {PricingFeature[]} */
const PRICING_FEATURES = [
  { label: "Real-browser audit, false alarms filtered out", all: true },
  { label: "Pages per standard audit", all: "Up to 1,000" },
  { label: "Score and problem counts by severity and area", all: true },
  {
    label: "Every problem with its page, evidence, fix and AI fix prompt",
    values: (teaser) => ({
      free: !teaser,
      fix_pack: "This report",
      proof_monitoring: "Every report",
      agency_workspace: "Every report"
    })
  },
  {
    label: "Fix files: code for every page, sitemap, robots.txt, llms.txt and a task spreadsheet",
    values: () => ({ fix_pack: "This report", proof_monitoring: "Every report", agency_workspace: "Every report" })
  },
  { label: "Guided repair pass: we go through the fixes with you", values: () => ({ fix_pack: true }) },
  {
    label: "How long reports are kept",
    values: () => ({
      free: "30 days",
      fix_pack: "That report, for good",
      proof_monitoring: "12 months",
      agency_workspace: "12 months"
    })
  },
  {
    label: "Compare any two kept reports of a site",
    values: () => ({ proof_monitoring: true, agency_workspace: true })
  },
  { label: "Score trend for each site over 12 months, even after full reports expire", all: true },
  {
    label: "Weekly reruns on verified sites",
    values: (teaser) => ({
      ...(teaser ? {} : { free: "5 sites", fix_pack: "5 sites" }),
      proof_monitoring: "5 sites",
      agency_workspace: "25 sites"
    })
  },
  {
    label: "Downtime alerts every 15 minutes on those sites",
    values: () => ({ proof_monitoring: true, agency_workspace: true })
  },
  {
    label: "Your logo, colours and domain on client reports",
    values: () => ({ agency_workspace: true })
  },
  {
    label: "Lead-capture audit widget",
    values: () => ({ agency_workspace: true })
  },
  { label: "Custom report domains", values: () => ({ agency_workspace: "3" }) },
  {
    label: "Sites you can add",
    values: () => ({ free: "5", fix_pack: "5", proof_monitoring: "5", agency_workspace: "25" })
  },
  {
    label: "One-click fixes in your CMS, previewed first and undoable",
    tableOnly: true,
    values: () => ({ fix_pack: "This report", proof_monitoring: "Every report", agency_workspace: "Every report" })
  },
  {
    label: "Backlinks: authority score, referring domains and the link gap against competitors",
    tableOnly: true,
    on: (pricing) => Boolean(pricing.backlinksOn),
    values: () => ({ free: "Score and counts", fix_pack: true, proof_monitoring: true, agency_workspace: true })
  },
  {
    label: "Alerts in Slack, Microsoft Teams, Discord or Google Chat",
    tableOnly: true,
    values: () => ({ proof_monitoring: true, agency_workspace: true })
  },
  { label: "API, MCP server for AI agents, CLI and SDKs", tableOnly: true, all: true },
  { label: "Webhooks for every event, for Zapier, n8n or your own code", tableOnly: true, all: true }
];

const SUBSCRIPTION_KEYS = [OFFER_KEYS.MONITORING, OFFER_KEYS.AGENCY_WORKSPACE];

/** @param {PricingFeature} feature
 * @param {string} planKey
 * @param {boolean} teaser */
function featureValue(feature, planKey, teaser) {
  if (feature.all !== undefined) return feature.all;
  return feature.values?.(teaser)[planKey] || false;
}

/** @param {unknown} value */
function pricingCheck(value) {
  if (typeof value === "string") return escapeHtml(value);
  return value
    ? `<span class="tick" aria-label="Included">✓</span>`
    : `<span class="dash" aria-label="Not included">–</span>`;
}

/** @param {PricingPlan["earlyBird"] | undefined} offer */
function earlyBirdLine(offer) {
  if (!offer) return "";
  return `<p class="plan-early"><span class="plan-early-badge">Early bird: save ${offer.savePercent}%</span> Regular price <s>${escapeHtml(offer.regularPrice)}</s>. Offer ends ${escapeHtml(offer.endsLabel)}.</p>`;
}

/** @param {PricingPlan} plan */
const trialLabel = (plan) => `How the ${plan.trialDays}-day free trial works`;

/** @param {PricingPlan} plan */
function trialTimelineHtml(plan) {
  const steps = trialTimeline({
    days: /** @type {number} only trial plans get here */ (plan.trialDays),
    price: plan.price,
    cadence: plan.cadence
  });
  return `<ol class="trial-timeline" aria-label="${trialLabel(plan)}">${steps
    .map((step) => `<li><strong>${escapeHtml(step.when)}</strong> <span>${escapeHtml(step.what)}</span></li>`)
    .join("")}</ol>
          <p class="plan-annual">Card required. One trial per account, for accounts that haven’t had a plan before.</p>`;
}

/** @param {PricingPlan | null | undefined} plan */
const trialStripHtml = (plan) =>
  plan
    ? `
      <section class="trial-strip" aria-label="${trialLabel(plan)}"><p class="trial-strip-title">${trialLabel(plan)}</p>${trialTimelineHtml(plan)}</section>`
    : "";

/** @type {Array<[string, string[]]>} */
const COMPARE_GROUPS = [
  [
    "Audits and reports",
    [
      "Pages per standard audit",
      "Score and problem counts",
      "Every problem with its page",
      "How long reports are kept",
      "Real-browser audit",
      "Compare any two kept reports",
      "Score trend",
      "Sites you can add",
      "Large rendered crawls"
    ]
  ],
  ["Fixes", ["Fix files", "Guided repair pass", "One-click fixes", "Fixes opened as a GitHub pull request"]],
  ["Monitoring", ["Weekly reruns", "Downtime alerts", "Alerts in Slack"]],
  ["AI and keywords", ["AI answer tracking", "Daily keywords", "Backlinks"]],
  ["Agency", ["Your logo", "Lead-capture audit widget", "Custom report domains", "Teammates"]],
  ["Connections", ["Search Console", "Bing Webmaster Tools", "API, MCP server", "Webhooks"]]
];

/** @param {PricingFeature[]} features */
function groupedFeatures(features) {
  const used = new Set();
  /** @type {Array<[string, PricingFeature[]]>} */
  const groups = COMPARE_GROUPS.map(([title, prefixes]) => [
    title,
    prefixes.flatMap((/** @type {string} */ prefix) => {
      const feature = features.find((item) => !used.has(item) && item.label.trim().startsWith(prefix));
      if (!feature) return [];
      used.add(feature);
      return [feature];
    })
  ]);
  groups.push(["More", features.filter((/** @type {PricingFeature} */ feature) => !used.has(feature))]);
  return groups.filter(([, picked]) => picked.length);
}

/** @param {PricingPlan} plan */
function pricedHeading(plan) {
  const price = String(plan.price ?? "").trim();
  if (!/\d/.test(price)) return plan.price;
  if (/month/i.test(plan.cadence)) return `${price} a month`;
  if (/one-time|once/i.test(plan.cadence)) return `${price} once`;
  if (/year/i.test(plan.cadence)) return `${price} a year`;
  return plan.price;
}

/** @param {string} key
 * @param {Partial<ReturnType<typeof publicPlans>["packaging"]>} packaging */
function planPackagingLines(key, packaging) {
  const lines = [];
  if (key === "proof_monitoring" && packaging.proSeats) {
    lines.push(`Invite ${packaging.proSeats} ${packaging.proSeats === 1 ? "teammate" : "teammates"}.`);
  }
  if (key === "agency_workspace" && packaging.invoiceEmail) {
    lines.push(
      `Prefer to pay yearly by invoice or bank transfer? Email <a href="mailto:${escapeHtml(packaging.invoiceEmail)}">${escapeHtml(packaging.invoiceEmail)}</a>.`
    );
    return lines.map((line) => `<p class="plan-annual">${line}</p>`).join("");
  }
  return lines.map((line) => `<p class="plan-annual">${escapeHtml(line)}</p>`).join("");
}

/** @param {string} origin
 * @param {PricingPlan} plan
 * @param {string} line */
function yearlyLink(origin, plan, line) {
  const href = String(plan.cta?.href || "");
  if (!href.includes("interval=month")) return line;
  return `<a href="${escapeHtml(`${origin}${href.replace("interval=month", "interval=year")}`)}">${line}</a>`;
}

/** @param {string} origin
 * @param {Parameters<typeof customerQuotesHtml>[0]} [quotes]
 * @param {PublicPricing} [pricing] */
export function pricingHtml(origin, pricing = publicPlans(), quotes = [], { newLook = false } = {}) {
  const { teaser } = pricing;
  const plans = /** @type {PricingPlan[]} */ (pricing.plans);
  const packaging = pricing.packaging || {};
  const features = [
    ...PRICING_FEATURES.filter((feature) => !feature.on || feature.on(pricing)),
    ...(pricing.extras || []).map((extra) => ({
      label: extra.label,
      tableOnly: Boolean(extra.tableOnly),
      values: () => extra.values
    })),
    {
      label: "Teammates",
      tableOnly: true,
      values: () => ({
        ...(packaging.proSeats ? { proof_monitoring: String(packaging.proSeats) } : {}),
        agency_workspace: String(PAID_AGENCY_LIMITS.teamSeats)
      })
    }
  ];
  const fixPack = plans.find((plan) => plan.key === "fix_pack");
  const yearlyOn = plans.some((plan) => plan.annual);
  const featuredAt = plans.findIndex((plan) => plan.featured);
  const primaryAt =
    !newLook || featuredAt >= 0
      ? -1
      : Math.max(
          0,
          plans.findIndex((plan) => plan.badge)
        );
  const trialPlan = newLook ? plans.find((plan) => plan.trialDays) : null;
  /** @param {string} label */
  const ctaLabel = (label) => (newLook && label.trim() === "Choose Agency Workspace" ? "Choose Agency" : label);
  const cards = plans
    .map(
      (plan, index) => `
        <article class="plan${plan.featured ? " featured" : ""}">
          ${plan.badge ? `<p class="plan-badge">${escapeHtml(plan.badge)}</p>` : ""}
          <h2>${escapeHtml(plan.name)}</h2>
          <p class="plan-price">${plan.price ? `<strong>${escapeHtml(plan.price)}</strong>` : ""}<span>${escapeHtml(plan.cadence)}</span></p>
          ${earlyBirdLine(plan.earlyBird)}
          ${plan.annual ? `<p class="plan-annual">${yearlyLink(origin, plan, `Or ${escapeHtml(plan.annual.price)} a year${plan.annual.perMonth ? ` (${escapeHtml(plan.annual.perMonth)} a month)` : ""}${plan.annual.savePct ? `, ${plan.annual.savePct}% less than monthly` : ""}.`)}</p>` : ""}
          <p class="plan-summary">${escapeHtml(plan.summary)}</p>
          ${planPackagingLines(plan.key, packaging)}
          ${plan.key === "agency_workspace" ? agencyBookingForm(origin, packaging.agencyBooking, { id: "pricing-agency-call" }) : ""}
          <a class="btn ${plan.featured || index === primaryAt ? "btn-primary" : "btn-secondary"}" href="${escapeHtml(`${origin}${plan.cta.href}`)}">${escapeHtml(ctaLabel(plan.cta.label))}</a>
          ${plan.trialDays && plan !== trialPlan ? trialTimelineHtml(plan) : ""}
          <p class="plan-includes">${plan.key === "free" ? "Includes:" : "Adds to the free audit:"}</p>
          <ul>
            ${features
              .filter((feature) => !feature.tableOnly)
              .flatMap((feature) => {
                const value = featureValue(feature, plan.key, teaser);
                const free = featureValue(feature, "free", teaser);
                if (!value || (plan.key !== "free" && (free === true || value === free))) return [];
                return [typeof value === "string" ? `${feature.label}: ${value.toLowerCase()}` : feature.label];
              })
              .map((line) => `<li>${escapeHtml(line)}</li>`)
              .join("")}
          </ul>
        </article>`
    )
    .join("");
  const shownAt = featuredAt >= 0 ? featuredAt : 0;
  /** @param {number} index */
  const off = (index) => (newLook && index !== shownAt ? ' class="compare-off"' : "");
  /** @param {PricingFeature} feature */
  const row = (feature) => `
            <tr>
              <th scope="row">${escapeHtml(feature.label)}</th>
              ${plans.map((plan, index) => `<td${off(index)}>${pricingCheck(featureValue(feature, plan.key, teaser))}</td>`).join("")}
            </tr>`;
  const rows = newLook ? "" : features.map(row).join("");
  const groupedRows = newLook
    ? groupedFeatures(features.filter((feature) => plans.some((plan) => featureValue(feature, plan.key, teaser))))
        .map(
          ([title, picked]) => `
            <tbody class="compare-group">
            <tr><th scope="colgroup" colspan="${plans.length + 1}">${escapeHtml(title)}</th></tr>${picked.map(row).join("")}
            </tbody>`
        )
        .join("")
    : "";
  const compareTable = newLook
    ? `<div class="compare-picker" role="group" aria-label="Show one plan">${plans
        .map(
          (plan, index) =>
            `<button type="button" aria-pressed="${index === shownAt}">${escapeHtml(String(plan.name).trim())}</button>`
        )
        .join("")}</div>
        <table class="compare" data-grouped="true">
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Feature</span></th>
                ${plans.map((plan, index) => `<th scope="col"${off(index)}>${escapeHtml(plan.name)}<span>${escapeHtml(pricedHeading(plan))}</span></th>`).join("")}
              </tr>
            </thead>${groupedRows}
          </table>`
    : "";
  const fixPackLine = fixPack?.price ? `Fixes are ${fixPack.price} per report.` : "";
  const region = pricing.region || null;
  const offers = (region ? [] : plans).flatMap((plan) => {
    const amount = /^\$(\d+(?:\.\d{1,2})?)$/.exec(String(plan.price || "").trim());
    if (!amount) return [];
    return [
      {
        "@type": "Offer",
        name: plan.name,
        description: plan.short || plan.summary,
        price: amount[1],
        priceCurrency: "USD",
        url: `${origin}/pricing`,
        availability: "https://schema.org/InStock"
      }
    ];
  });
  const lead = teaser
    ? "The free audit loads up to 1,000 pages in a real browser and shows your score and names every problem it found, by severity and area. Unlock a report to see the pages, the evidence and the fix for each one."
    : "Check a page or audit up to 1,000 pages free. When a report finds real problems, the Fix Pack gives you every fix as ready-to-ship files, a guided repair pass and the rerun that confirms it.";
  const leadFirst = lead.slice(0, lead.indexOf(". ") + 1);
  const leadRest = lead.slice(leadFirst.length + 1);
  return publicProductPageHtml({
    origin,
    path: "/pricing",
    structuredData: [
      serviceLd(
        origin,
        "Website and AI search audits that load every page in a real browser, list each problem with its evidence and fix, and rerun to confirm it.",
        offers
      )
    ],
    title: "Pricing: free audit, Fix Pack and plans",
    description: teaser
      ? "A free SEO audit shows your score and names every problem it found. Unlock one report with a Fix Pack, or every report with a plan."
      : "Free page checks and free site audits. The Fix Pack is offered only when a report finds real problems.",
    eyebrow: "Pricing",
    heading: teaser ? "See what’s wrong for free. Pay to see how to fix it." : `Audits are free. ${fixPackLine}`.trim(),
    lead: newLook ? leadFirst : lead,
    heroEnd: newLook ? `<p class="lead-more">${escapeHtml(leadRest)}</p>` : "",
    body: `
      <section class="plans" id="plans" aria-label="Plans">${cards}
      </section>${trialStripHtml(trialPlan)}
      ${fixPack && plans.some((plan) => plan.key === "proof_monitoring") ? `<p class="plan-note plan-chooser">Fixing one site once? A Fix Pack unlocks that report for good, with no subscription. Auditing again after every change? Pro unlocks every report you run.</p>` : ""}
      <p class="plan-note">${region ? `Prices adjusted for ${escapeHtml(region.name)}, for billing addresses there. ` : "Prices are in US dollars. "}Checkout shows the final price in your currency, with any local tax, before you pay.${pricing.pricesUpdatedOn ? ` Plans last updated on ${escapeHtml(longDate(pricing.pricesUpdatedOn))}.` : ""}</p>
      <p class="plan-note">${SUPPORT_REPLY_PROMISE.general}</p>
      ${!newLook || plans.some((plan) => SUBSCRIPTION_KEYS.includes(plan.key)) ? `<p class="plan-note">Your first plan payment is refundable in full within 14 days. Cancel any time under Billing.</p>` : ""}
      ${packaging.dataCredits ? `<p class="plan-note">Need more rank checks, AI answers, research, competitor ads or AI drafts this month? Top up paid data from Billing. It’s a one-time payment, not a subscription.</p>` : ""}
      ${packaging.nonprofit ? `<p class="plan-note">Students, schools and nonprofits can ask for a discount on Pro. Sign in and ask under Billing.</p>` : ""}
      <section class="band">
        <h2>Compare plans</h2>
        ${
          compareTable ||
          `<table class="compare">
            <thead>
              <tr>
                <th scope="col"><span class="sr-only">Feature</span></th>
                ${plans.map((plan) => `<th scope="col">${escapeHtml(plan.name)}<span>${escapeHtml(plan.price)}</span></th>`).join("")}
              </tr>
            </thead>
            <tbody>${rows}
            </tbody>
          </table>`
        }
      </section>${
        quotes.length
          ? customerQuotesHtml(
              quotes,
              newLook
                ? `\n        <p><a href="${origin}${PROOF_LINK.href}">${escapeHtml(PROOF_LINK.label)}</a></p>`
                : ""
            )
          : caseStudyBandHtml(origin, { newLook })
      }
    `,
    nextSteps: !newLook,
    faq: [
      {
        q: "When do I pay?",
        a: teaser
          ? "Only when you want the details. The audit is free and shows your score and names every problem it found. To see the pages, evidence and fix for each one, unlock that report with a Fix Pack, or choose a plan that unlocks every report. Either way, the final price including any local tax is shown at checkout before you pay."
          : "Only if you buy a Fix Pack or a plan. Page checks and site audits are free. For a Fix Pack or a plan, the final price including any local tax is shown at checkout before you pay."
      },
      {
        q: "Who processes payment?",
        a: "Dodo Payments handles checkout as merchant of record: cards, local taxes and receipts. We never see or store your card details."
      },
      ...(packaging.vatInvoices
        ? [
            {
              q: "Can I get a VAT or GST invoice?",
              a: `Yes. ${VAT_INVOICE_LINE} Add your business name and tax ID at checkout.`
            }
          ]
        : []),
      {
        q: "Can I cancel or get a refund?",
        a: `Yes. Pro and Agency Workspace ${yearlyOn ? "renew monthly or yearly, whichever you chose" : "renew monthly (yearly billing is coming soon)"}, and you can cancel any time under Billing. When you cancel, you can choose to pause instead. New Pro customers start with a free trial, and cancelling before it ends costs nothing. Your first plan payment is refundable in full within 14 days, and so is a Fix Pack whose repair pass hasn’t started. The terms page has the details.`
      },
      {
        q: "Do you guarantee rankings or traffic?",
        a: "No. We show what is broken, help you fix it, and rerun the same audit to confirm the fix. No ranking or traffic guarantee is made."
      },
      {
        q: "Will you change my site?",
        a: "Only when you say so. You approve each fix before anything changes on your site, and a CMS change can be undone. Then we rerun the audit to confirm."
      },
      {
        q: "How is this different from tools where an AI agent applies every fix in one command?",
        a: "One-command tools let your AI agent apply every fix automatically. That is fast. The Fix Pack is slower and more careful: every fix comes with evidence from a real browser, you approve each one before anything changes, and a rerun shows what actually got fixed."
      },
      {
        q: "Is monitoring included?",
        a: teaser
          ? "With Pro or Agency Workspace. Verified sites get a weekly rerun, with a list of what got fixed, what is still open and what is new, and a check every 15 minutes that emails you if a site goes down. With a Fix Pack: " +
            FIX_PACK_RERUN_SENTENCE
          : "Yes. Every account gets a weekly rerun on up to 5 verified sites, with a list of what got fixed, what is still open and what is new."
      },
      {
        q: "Where are branded reports and the audit widget?",
        a: "Branded client reports, custom report domains and the lead-capture audit widget come with Agency Workspace."
      }
    ],
    extraStyle: `${QUOTES_STYLE}
      .plans { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(min(230px, 100%), 1fr)); margin: 0 0 16px; }
      .plan-note { color: var(--ink-muted); font-size: 14px; margin: 0 0 48px; }
      .plan-chooser { color: var(--ink); font-size: 16px; margin-bottom: 16px; }
      .plan { align-content: start; background: var(--card-bg); border: 1px solid var(--line); border-radius: var(--radius-xl); box-shadow: var(--shadow-sm); display: grid; gap: 16px; padding: 28px 24px; position: relative; min-width: 0; }
      .plan.featured { background: linear-gradient(180deg, var(--accent-surface), transparent 45%), var(--card-bg); border-color: var(--line-accent); box-shadow: var(--shadow-accent); }
      .plan h2 { font-size: 20px; margin: 0; }
      .plan-badge { background: var(--accent); border-radius: 999px; color: var(--accent-ink); font-size: 12px; font-weight: 600; justify-self: start; margin: 0; padding: 4px 10px; position: absolute; right: 20px; top: 24px; }
      .plan:not(.featured) .plan-badge { background: var(--line); color: var(--ink); }
      .plan-price { display: grid; gap: 4px; margin: 0; }
      .plan-price strong { color: var(--ink); font-size: 44px; letter-spacing: -0.03em; line-height: 1; }
      .plan-price span { color: var(--ink-muted); font-size: 14px; }
      .plan-summary { margin: 0; min-height: 104px; }
      .plan-annual { color: var(--ink-soft); font-size: 14px; margin: 0; }
      .trial-timeline { border-left: 2px solid var(--line-accent); display: grid; gap: 6px; list-style: none; margin: 4px 0 0; padding: 0 0 0 12px; }
      .plan .trial-timeline li { color: var(--ink-soft); font-size: 14px; line-height: 1.45; padding-left: 0; }
      .plan .trial-timeline li::before { content: none; }
      .trial-timeline strong { color: var(--ink); font-weight: 600; margin-right: 4px; }
      .plan-early { color: var(--ink-soft); font-size: 14px; line-height: 1.5; margin: 0; }
      .plan-early-badge { background: var(--accent); border-radius: 999px; color: var(--accent-ink); display: inline-block; font-size: 13px; font-weight: 700; margin: 0 6px 4px 0; padding: 3px 10px; }
      .plan-early s { color: var(--ink-muted); }
      .plan .btn { width: 100%; }
      .plan-includes { border-top: 1px solid var(--line); color: var(--ink); font-size: 14px; font-weight: 600; margin: 4px 0 0; padding-top: 20px; }
      .plan ul { display: grid; gap: 10px; list-style: none; margin: 0; padding: 0; }
      .plan li { font-size: 15px; line-height: 1.5; padding-left: 26px; position: relative; }
      .plan li::before { color: var(--accent); content: "✓"; font-weight: 700; left: 0; position: absolute; }
      .compare { border-collapse: collapse; table-layout: fixed; width: 100%; }
      .compare th:first-child { width: 36%; }
      .compare th, .compare td { border-bottom: 1px solid var(--line); font-size: 15px; padding: 14px 12px; text-align: center; }
      .compare thead th { color: var(--ink); font-weight: 600; vertical-align: bottom; }
      .compare thead th span { color: var(--ink-muted); display: block; font-size: 13px; font-weight: 500; margin-top: 2px; }
      .compare tbody th { color: var(--ink-soft); font-weight: 500; text-align: left; }
      .compare td { color: var(--ink-soft); }
      .compare .tick { color: var(--accent); font-weight: 700; }
      .compare .dash { color: var(--ink-muted); }
      @media (max-width: 900px) { .plan-summary { min-height: 0; } }
      @media (max-width: 600px) { .compare th, .compare td { font-size: 12px; overflow-wrap: anywhere; padding: 10px 3px; } .compare th:first-child { width: 30%; } .compare thead th span { font-size: 11px; } }
    `
  });
}
