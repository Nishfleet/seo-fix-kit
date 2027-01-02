import { escapeHtml } from "../../../shared/html.js";
import { FIX_PACK_RERUN_SENTENCE, PAID_AGENCY_LIMITS, PAID_MONITOR_LIMIT } from "../../../shared/offers.js";
import { AI_VISIBILITY_CADENCE_DAYS, AI_VISIBILITY_LIMITS } from "../../../shared/ai-visibility.js";
import { DAILY_TOP_LIMIT, RUN_ANSWER_CAP } from "../../../shared/ai-visibility-depth.js";
import {
  AUTOPILOT_KINDS,
  AUTOPILOT_MAX_CHANGES,
  AUTOPILOT_PER_PAGE,
  DEFAULT_KINDS
} from "../../../shared/autopilot.js";
import { DAILY_SEND_CAP } from "../../../shared/outreach-mail.js";
import { AI_VISIBILITY_OFFERS } from "../../lib/ai-visibility.js";
import { trackedEnginesText } from "../../lib/ai-answer-engines.js";
import { TRIAL_AI_VISIBILITY_SITES } from "../../lib/pro-trial.js";
import { publicProductPageHtml } from "./layout.js";

/** @typedef {{ fixPack?: string, earlyBird?: { price: string, regularPrice: string, endsLabel: string } | null, pro?: string, agency?: string }} FeaturePrices */
/** @typedef {{ engines: string, mailbox: boolean, linkGraph: boolean }} FeatureSwitches */
/** @typedef {{ src: string, width: number, height: number, phone: { width: number, height: number }, small: { width: number, height: number }, alt: string, caption: string }} FeatureShot */
/** @typedef {{ slug: string, name: string, title: string, description: string, heading: string, lead: (on: FeatureSwitches) => string, summary: string, shot: FeatureShot, does: (on: FeatureSwitches) => string[], limits: (on: FeatureSwitches) => string[], forWho: string, plans: string, cost: (prices: FeaturePrices) => string }} FeaturePage */

const EXAMPLE = "A screen from the app, with example data for fernwaysupply.example, a made-up outdoor shop.";

/** @param {number} count */
const words = (count) =>
  ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"][count] || String(count);

/** @param {string[]} items */
const joinAnd = (items) => (items.length < 2 ? items.join("") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`);

/** @param {FeaturePrices} prices */
const planCost = (prices) =>
  prices.pro && prices.agency
    ? `Pro is ${prices.pro} for up to ${PAID_MONITOR_LIMIT} monitored sites. Agency Workspace is ${prices.agency} for up to ${PAID_AGENCY_LIMITS.clientSites} client sites and ${PAID_AGENCY_LIMITS.teamSeats} team seats.`
    : `Pro covers up to ${PAID_MONITOR_LIMIT} monitored sites and Agency Workspace up to ${PAID_AGENCY_LIMITS.clientSites} client sites and ${PAID_AGENCY_LIMITS.teamSeats} team seats. Both prices are on the pricing page and at checkout.`;

/** @param {FeaturePrices} prices */
const fixPackCost = (prices) => {
  if (prices.earlyBird)
    return `A Fix Pack is ${prices.earlyBird.price} per report until ${prices.earlyBird.endsLabel}, then ${prices.earlyBird.regularPrice}. One payment, no subscription.`;
  if (prices.fixPack) return `A Fix Pack is ${prices.fixPack} per report. One payment, no subscription.`;
  return "One payment per report, no subscription. The price is on the pricing page and at checkout.";
};

const autopilotKinds = joinAnd(Object.values(AUTOPILOT_KINDS).map((kind) => kind.label.toLowerCase()));
const autopilotDefaults = joinAnd(DEFAULT_KINDS.map((key) => AUTOPILOT_KINDS[key].label.toLowerCase()));

/** @type {FeaturePage[]} */
export const FEATURE_PAGES = [
  {
    slug: "ai-answer-tracking",
    name: "AI answer tracking",
    title: "AI answer tracking: what AI answers say about you",
    description:
      "Every week SEO Fix Kit asks AI answer engines your buyers' questions and records whether each answer names you, cites you or names a competitor instead.",
    heading: "See what AI answers say about you.",
    lead: ({ engines }) =>
      engines
        ? `Every week, SEO Fix Kit asks ${engines} the questions your buyers ask, and records whether each answer names you, links to you, or names a competitor instead.`
        : "Every week, SEO Fix Kit asks AI answer engines the questions your buyers ask, and records whether each answer names you, links to you, or names a competitor instead. It is switching on soon.",
    summary: "Weekly checks of whether AI answers name and cite you, and who they name instead.",
    shot: {
      src: "/features/ai-answer-tracking.webp",
      width: 913,
      height: 742,
      small: { width: 592, height: 1554 },
      phone: { width: 780, height: 1499 },
      alt: "AI visibility in SEO Fix Kit for fernwaysupply.example: named in 13 of 32 answers, the share of mentions for each brand, and each question per engine",
      caption: EXAMPLE
    },
    does: ({ engines }) => [
      `Suggests up to ${AI_VISIBILITY_LIMITS.defaultPrompts} questions from your audit's keywords, page titles and competitors, plus one with your brand name. You can edit them, up to ${AI_VISIBILITY_LIMITS.prompts} per site.`,
      `Compares you with up to ${AI_VISIBILITY_LIMITS.competitors} competitors: share of voice, and who gets named when you don't.`,
      "Reads each answer that names you for its tone, the objections it raises and any claim that contradicts the facts on your site.",
      "Sends one alert per check when a citation is lost, by email, webhook or chat, with a drafted answer and FAQ markup for the top three losses.",
      `Keeps a trend of the last 12 checks${engines ? ", per engine," : ""} with a CSV download.`
    ],
    limits: ({ engines }) => [
      `AI answers are tracked for up to ${AI_VISIBILITY_OFFERS.proof_monitoring} sites on Pro and ${AI_VISIBILITY_OFFERS.agency_workspace} on Agency Workspace. That is separate from the ${PAID_MONITOR_LIMIT} sites Pro audits every week. During the Pro trial, AI answers are tracked for ${words(TRIAL_AI_VISIBILITY_SITES)} site.`,
      `Each site is checked every ${AI_VISIBILITY_CADENCE_DAYS} days. Daily checks cover only your top ${DAILY_TOP_LIMIT.proof_monitoring} questions on Pro, or ${DAILY_TOP_LIMIT.agency_workspace} on Agency Workspace, and only if you turn them on.`,
      `A check asks at most ${RUN_ANSWER_CAP.proof_monitoring} answers on Pro and ${RUN_ANSWER_CAP.agency_workspace} on Agency Workspace.`,
      engines
        ? `Only the engines that are switched on are asked: today that is ${engines}.`
        : "No answer engine is switched on yet, so no answers are collected until one is.",
      "An answer that fails is counted as no answer, never as not named.",
      "It shows which answers cite you today. It does not promise they will cite you tomorrow."
    ],
    forWho:
      "Site owners and agencies who want to know whether AI answers recommend them for the questions buyers ask, and which pages to fix when they don't.",
    plans: "Pro and Agency Workspace",
    cost: (prices) =>
      prices.pro && prices.agency
        ? `Pro is ${prices.pro}: it audits up to ${PAID_MONITOR_LIMIT} sites every week and tracks AI answers for ${AI_VISIBILITY_OFFERS.proof_monitoring} of them. Agency Workspace is ${prices.agency} and tracks AI answers for up to ${AI_VISIBILITY_OFFERS.agency_workspace} client sites.`
        : `Pro audits up to ${PAID_MONITOR_LIMIT} sites every week and tracks AI answers for ${AI_VISIBILITY_OFFERS.proof_monitoring} of them. Agency Workspace tracks AI answers for up to ${AI_VISIBILITY_OFFERS.agency_workspace} client sites. Both prices are on the pricing page and at checkout.`
  },
  {
    slug: "fix-pack",
    name: "Fix Pack",
    title: "Fix Pack: one report's fixes, one payment",
    description:
      "Unlock one saved report for good: every problem, the page it is on, the evidence and ready-to-ship fix files, then a rerun that shows what got fixed.",
    heading: "Fix one report. Pay once.",
    lead: () =>
      "A Fix Pack unlocks one saved report for good: every problem, the page it is on, the evidence and the fix files to ship it. Then a rerun shows what got fixed.",
    summary: "One report unlocked for good, with fix files and a rerun that confirms them.",
    shot: {
      src: "/features/fix-pack.webp",
      width: 913,
      height: 815,
      small: { width: 592, height: 1771 },
      phone: { width: 780, height: 1695 },
      alt: "A paid SEO Fix Kit report for fernwaysupply.example: 36 pages checked, the score now and after the first three fixes, and the payment confirmed",
      caption: EXAMPLE
    },
    does: () => [
      "Shows every problem the audit proved, the pages it is on and what the browser saw.",
      "Gives you the fixes as a download: FIXES.md in fix-first order, fixes.csv for a tracker, AI-PROMPT.txt for an AI coding assistant, ready code and a sitemap.",
      "Includes one guided repair pass: we go through the fixes with you.",
      FIX_PACK_RERUN_SENTENCE,
      "Each rerun marks every problem fixed or still open."
    ],
    limits: () => [
      "One report of one site. Another report, or another site, needs another Fix Pack or a plan.",
      "You buy it from a saved report that found real problems. A clean report has nothing to sell.",
      "It does not include AI answer tracking, Autopilot or mailbox outreach. Those come with Pro and Agency Workspace.",
      "A full refund within 14 days, as long as the repair pass hasn't started.",
      "No ranking, traffic or AI citation guarantees."
    ],
    forWho: "Site owners fixing one site once, who would rather pay for one report than keep a subscription.",
    plans: "a one-time payment",
    cost: fixPackCost
  },
  {
    slug: "autopilot",
    name: "Autopilot",
    title: "Autopilot: safe fixes after every audit",
    description:
      "After each audit of a connected site, Autopilot applies the safe fixes you allowed, checks each one on the live page and undoes any that did not show.",
    heading: "Ship the safe fixes after every audit.",
    lead: () =>
      "After each new audit of a site connected to your CMS, Autopilot picks the safe fixes you allowed, asks first, writes them, and checks each one on the live page.",
    summary: "Safe CMS fixes after each audit, checked on the live page and undone if they don't show.",
    shot: {
      src: "/features/autopilot.webp",
      width: 713,
      height: 695,
      small: { width: 576, height: 1958 },
      phone: { width: 780, height: 1676 },
      alt: "Autopilot in SEO Fix Kit for fernwaysupply.example: fixes waiting for approval, each with its before and after",
      caption: EXAMPLE
    },
    does: () => [
      `Picks only the kinds of fix you allow: ${autopilotKinds}. ${autopilotDefaults.charAt(0).toUpperCase()}${autopilotDefaults.slice(1)} are on by default.`,
      "Asks first by default: the fixes wait with their before and after until you approve or dismiss them.",
      "Writes each fix through your CMS connection, then loads the live page and undoes any change that didn't show.",
      "Emails you after each run with what changed, what was kept and what was undone."
    ],
    limits: () => [
      "Pro and Agency Workspace only, on a site connected in the CMS panel of its report.",
      `At most ${AUTOPILOT_PER_PAGE} changes a page and ${AUTOPILOT_MAX_CHANGES} a run.`,
      `Only ${autopilotKinds}. It never rewrites content, adds redirects or changes code.`,
      "A page edited since the audit is left alone.",
      "If more than half of a run's changes have to be undone, Autopilot pauses itself and says why. It also stops when the plan ends or the CMS connection goes."
    ],
    forWho:
      "Owners and agencies whose sites run on a connected CMS, who want routine metadata fixes done every week without losing the final say.",
    plans: "Pro and Agency Workspace",
    cost: planCost
  },
  {
    slug: "link-outreach",
    name: "Link outreach",
    title: "Link outreach: who to ask for a link, and how",
    description:
      "One ranked list of sites worth asking for a link, each with the reason, a contact and a drafted email, plus checks that promised links went live.",
    heading: "Know who to ask for a link, then ask.",
    lead: () =>
      "Each unlocked report ranks the sites worth asking for a link and says why each one is there. Find a contact, draft the email, and check that the link went live.",
    summary: "A ranked list of sites to ask for a link, with contacts, drafts and live-link checks.",
    shot: {
      src: "/features/link-outreach.webp",
      width: 743,
      height: 561,
      small: { width: 592, height: 1549 },
      phone: { width: 780, height: 1411 },
      alt: "Who to ask for a link next, in SEO Fix Kit for fernwaysupply.example: sites to ask, with each score and why it is on the list",
      caption: EXAMPLE
    },
    does: ({ mailbox, linkGraph }) => [
      `Ranks the sites worth asking from the signals your account already has, such as ${linkGraph ? "sites that link to your competitors but not to you, " : ""}sites AI answers cite for your buyers' questions and best-of lists that leave you out, and says why each is there.`,
      "Finds recent news stories and Hacker News posts that name your brand without linking to you, and journalist requests that match your topics.",
      "Finds public contact emails and contact pages on a prospect's site, and drafts a short email for each prospect.",
      mailbox
        ? "Sends from your own Gmail or Outlook with up to two follow-ups, and stops them when the prospect replies."
        : "Keeps track of who you asked and what they said.",
      "Checks that a promised link went live, then watches won links every week and tells you if one is removed."
    ],
    limits: ({ mailbox }) => [
      "The ranked list comes with every unlocked report. Sending from your mailbox, follow-ups and the weekly watch of won links need Pro or Agency Workspace.",
      mailbox
        ? `At most ${DAILY_SEND_CAP} outreach emails a day per account, and one first email per prospect. Nothing is sent until you press send.`
        : "Nothing is sent for you: you write to each prospect yourself.",
      "Third-party pages are read politely: robots.txt is obeyed and private addresses are refused.",
      "Journalist requests come from public posts on mastodon.social and journa.host. X and Bluesky are not read.",
      "No promise that anyone links to you."
    ],
    forWho:
      "Owners and agencies who want earned links without buying a separate outreach tool, and want to know which sites matter to AI answers.",
    plans: "every unlocked report, with mailbox sending on Pro and Agency Workspace",
    cost: (prices) => `${planCost(prices)} ${fixPackCost(prices)}`
  }
];

export const FEATURE_PATHS = ["/features", ...FEATURE_PAGES.map((page) => `/features/${page.slug}`)];

const SHOT_STYLE = `
      .feature-shot { margin: 0 0 48px; width: 100%; }
      .feature-shot-frame { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
      .feature-shot img { display: block; height: auto; margin-inline: auto; max-width: 100%; width: 100%; }
      @media (max-width: 900px) { .feature-shot { margin-inline: auto; } }
      .feature-shot figcaption { color: var(--ink-muted); font-size: 14px; margin-top: 12px; }
      .feature-limits li { background: none; border: 0; border-left: 3px solid var(--line); border-radius: 0; padding: 4px 0 4px 14px; }
      .feature-list { display: grid; gap: 16px; grid-template-columns: repeat(2, minmax(0, 1fr)); list-style: none; margin: 0 0 40px; padding: 0; }
      .feature-list li { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; display: grid; gap: 8px; padding: 20px; }
      .feature-list h2 { font-size: 20px; margin: 0; }
      .feature-list h2 a, .feature-see a { display: inline-block; padding: 12px 0; }
      :root[data-look="new"] .feature-see a { display: inline; padding: 5px 0; }
      .feature-list p { margin: 0; }
      .feature-list .feature-plan { color: var(--ink-muted); font-size: 14px; }
      .feature-list img { background: #fff; border: 1px solid var(--line); border-radius: 8px; box-sizing: border-box; display: block; height: auto; margin-bottom: 8px; margin-inline: auto; max-width: min(100%, 555px); padding: 8px; width: 100%; }
      :root[data-look="new"] .feature-list li { align-content: start; background: #fff; border-color: #dbe2eb; }
      @media (min-width: 1024px) { :root[data-look="new"] .feature-list img { padding: 40px 52px; } }
      :root[data-look="new"] .feature-shot-frame { background: #fff; border-color: #dbe2eb; }
      @media (min-width: 901px) { :root[data-look="new"] .feature-shot-frame { background: #f5f7fa; border: 0; padding: 32px; } :root[data-look="new"] .feature-shot img { background: #fff; border-radius: 8px; } }
      @media (max-width: 900px) { :root[data-look="new"] .feature-shot-frame { padding-top: 12px; } }
      @media (max-width: 374px) { :root[data-look="new"] .feature-shot-frame { padding: 8px; } }
      @media (max-width: 760px) { .feature-list { grid-template-columns: 1fr; } }
      @media (max-width: 480px) { .feature-list img { max-width: min(100%, 296px); } }
      @media (max-width: 374px) { :root[data-look="new"] .feature-list img { border: 0; margin: -16px -16px 0; max-width: none; padding: 4px 4px 0; width: calc(100% + 32px); } }`;

const PHONE_SHOT = "(max-width: 900px)";
const SMALL_SHOT = "(max-width: 374px)";
const CARD_SHOT = { width: 716, height: 537 };
const PHONE_CARD = "(max-width: 480px)";
const PHONE_CARD_SHOT = { width: 560, height: 420 };

/** @param {FeatureShot} shot @param {"small" | "phone" | "card" | "card-phone"} kind */
const variant = (shot, kind) => shot.src.replace(/\.webp$/, `-${kind}.webp`);

/** @param {string} src */
const twice = (src) => `${src} 1x, ${src.replace(/\.webp$/, "-2x.webp")} 2x`;

/** @param {FeatureShot} shot */
const shotStyle = (shot) => `
      .feature-shot img { max-width: min(100%, ${shot.width}px); }
      @media (max-width: 900px) { .feature-shot { max-width: ${shot.phone.width / 2}px; } }
      @media (max-width: 374px) { .feature-shot { max-width: ${shot.small.width / 2}px; } }`;

/** @param {FeatureShot} shot @param {boolean} eager */
const shotHtml = (shot, eager) => `
      <figure class="feature-shot">
        <div class="feature-shot-frame"><picture><source media="${SMALL_SHOT}" srcset="${variant(shot, "small")}" width="${shot.small.width}" height="${shot.small.height}" /><source media="${PHONE_SHOT}" srcset="${variant(shot, "phone")}" width="${shot.phone.width}" height="${shot.phone.height}" /><img src="${shot.src}" width="${shot.width}" height="${shot.height}" alt="${escapeHtml(shot.alt)}" srcset="${twice(shot.src)}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async" /></picture></div>
        <figcaption>${escapeHtml(shot.caption)}</figcaption>
      </figure>`;

/** @param {FeatureShot} shot @param {boolean} first */
const cardPicture = (shot, first) =>
  `<picture><source media="${PHONE_CARD}" srcset="${variant(shot, "card-phone")}" width="${PHONE_CARD_SHOT.width}" height="${PHONE_CARD_SHOT.height}" /><img src="${variant(shot, "card")}" srcset="${twice(variant(shot, "card"))}" width="${CARD_SHOT.width}" height="${CARD_SHOT.height}" alt=""${first ? ' fetchpriority="high"' : ' loading="lazy"'} decoding="async" /></picture>`;

/** @param {string[]} items */
const list = (items) => items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");

/** @param {Partial<Env>} env @param {{ mailbox?: boolean, linkGraph?: boolean }} [extra] @returns {FeatureSwitches} */
const switchesFor = (env, { mailbox = false, linkGraph = false } = {}) => ({
  engines: trackedEnginesText(env),
  mailbox,
  linkGraph
});

/** @param {string} origin @param {string | undefined} slug @param {Partial<Env>} [env] @param {{ newLook?: boolean }} [look] @param {FeaturePrices} [prices] @param {{ mailbox?: boolean, linkGraph?: boolean }} [extra] */
export const featurePageHtml = (origin, slug, env = {}, { newLook = false } = {}, prices = {}, extra = {}) => {
  const page = FEATURE_PAGES.find((item) => item.slug === slug);
  if (!page) return null;
  const on = switchesFor(env, extra);
  const others = FEATURE_PAGES.filter((item) => item.slug !== page.slug)
    .map((item) => `<a href="${origin}/features/${item.slug}">${escapeHtml(item.name)}</a>`)
    .join(" · ");
  return publicProductPageHtml({
    origin,
    path: `/features/${page.slug}`,
    title: page.title,
    description: page.description,
    eyebrow: page.name,
    heading: page.heading,
    lead: page.lead(on),
    withHeroActions: true,
    afterHero: shotHtml(page.shot, true),
    extraStyle: SHOT_STYLE + shotStyle(page.shot),
    nextSteps: false,
    body: `
      <section class="band">
        <h2>What it does</h2>
        <ul class="check-list">${list(page.does(on))}</ul>
      </section>
      <section class="band">
        <h2>Its limits</h2>
        <ul class="check-list feature-limits">${list(page.limits(on))}</ul>
      </section>
      <section class="band">
        <h2>Who it is for</h2>
        <p>${escapeHtml(page.forWho)}</p>
      </section>
      <section class="band" id="cost">
        <h2>What it costs</h2>
        <p>${escapeHtml(page.cost(prices))} See <a href="${origin}/pricing#plans">pricing</a>.</p>
        <p class="feature-more">More of the product: ${others}${newLook ? "" : ` · <a href="${origin}/features">all features</a>`}.</p>
      </section>`
  });
};

/** @param {string} origin */
export const featuresIndexHtml = (origin) =>
  publicProductPageHtml({
    origin,
    path: "/features",
    title: "Features: one page for each job",
    description:
      "What SEO Fix Kit does beyond the audit: AI answer tracking, the Fix Pack, Autopilot and link outreach, each with its limits stated plainly.",
    eyebrow: "Product",
    heading: "One tool for each job after the audit.",
    lead: "Every plan starts with the same audit: each page loaded in a real browser, and only problems it can prove. These are the jobs that come after it, each with its limits stated plainly.",
    withHeroActions: true,
    extraStyle: SHOT_STYLE,
    nextSteps: false,
    body: `
      <ul class="feature-list" aria-label="Features">${FEATURE_PAGES.map(
        (page, index) => `
        <li>${cardPicture(page.shot, index === 0)}<h2><a href="${origin}/features/${page.slug}">${escapeHtml(page.name)}</a></h2><p>${escapeHtml(page.summary)}</p><p class="feature-plan">Comes with ${escapeHtml(page.plans)}.</p></li>`
      ).join("")}
      </ul>
      <p class="feature-see">See <a href="${origin}/pricing#plans">plans and prices</a> or <a href="${origin}/demo">a sample report</a>.</p>`
  });
