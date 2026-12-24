import { escapeHtml } from "../../shared/html.js";
import { OFFER_KEYS } from "../../shared/offers.js";
import {
  AGENCY_TOOLS,
  AGENCY_TOOLS_CHECKED,
  AGENCY_TOOLS_LEFT_OUT,
  AGENCY_TOOLS_PATH,
  SEO_FIX_KIT_ENTRY
} from "../../shared/agency-tools.js";
import { publicProductPageHtml } from "./pages.js";

const STYLE = `
      .list-disclosure { border: 1px solid var(--line); border-radius: 8px; margin: 0 0 24px; padding: 12px 16px; }
      .tool-facts { display: grid; gap: 12px 32px; grid-template-columns: repeat(2, minmax(0, 1fr)); margin: 16px 0; }
      .tool-facts dt { font-weight: 600; margin: 0 0 4px; }
      .tool-facts dd { margin: 0; }
      @media (max-width: 760px) { .tool-facts { grid-template-columns: minmax(0, 1fr); } }`;

const toolId = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const longDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  });

const checkedOn = (date) => `<time datetime="${date}">${longDate(date)}</time>`;

const items = (list) => list.map((item) => `<li>${escapeHtml(item)}</li>`).join("");

const strengths = ([first, second], newLook) =>
  newLook
    ? `<div class="vs-strengths">${[first, second]
        .map(
          (box) =>
            `<div class="${box.ours ? "vs-ours" : ""}"><h3>${escapeHtml(box.title)}</h3><ul>${items(box.list)}</ul></div>`
        )
        .join("")}</div>`
    : [first, second]
        .map((box) => `<h3>${escapeHtml(box.title)}</h3><ul class="check-list">${items(box.list)}</ul>`)
        .join("\n        ");

const facts = (suits, price) =>
  `<dl class="tool-facts"><div><dt>Who it suits</dt><dd>${suits}</dd></div><div><dt>Starting price</dt><dd>${price}</dd></div></dl>`;

const rivalSection = (origin, tool, newLook) => {
  const id = toolId(tool.name);
  return `
      <section class="band tool-pick" id="${id}" aria-labelledby="${id}-title">
        <h2 id="${id}-title">${escapeHtml(tool.name)}</h2>
        ${facts(escapeHtml(tool.suits), escapeHtml(tool.startsAt))}
        ${strengths(
          [
            { title: `Where ${tool.name} beats SEO Fix Kit`, list: tool.theyWin },
            { title: "Where SEO Fix Kit is stronger", list: tool.weWin, ours: true }
          ],
          newLook
        )}
        <p><a href="${origin}/vs/${tool.vsSlug}">SEO Fix Kit vs ${escapeHtml(tool.name)}, in full</a></p>
      </section>`;
};

const ourPrice = (origin, prices) => {
  const pro = prices[OFFER_KEYS.MONITORING];
  const agency = prices[OFFER_KEYS.AGENCY_WORKSPACE];
  const page = `<a href="${origin}/pricing#plans">pricing page</a>`;
  return pro && agency
    ? `Our ${page} lists Pro at ${pro} and Agency Workspace at ${agency}. A one-time Fix Pack unlocks a single report.`
    : `Pro and Agency Workspace prices are on our ${page} and at checkout. A one-time Fix Pack unlocks a single report.`;
};

const ourSection = (origin, prices, newLook) => `
      <section class="band tool-pick" id="seo-fix-kit" aria-labelledby="seo-fix-kit-title">
        <h2 id="seo-fix-kit-title">SEO Fix Kit (ours)</h2>
        ${facts(escapeHtml(SEO_FIX_KIT_ENTRY.suits), ourPrice(origin, prices))}
        ${strengths(
          [
            { title: "Where SEO Fix Kit is strong", list: SEO_FIX_KIT_ENTRY.strengths, ours: true },
            { title: "Where SEO Fix Kit falls short", list: SEO_FIX_KIT_ENTRY.gaps }
          ],
          newLook
        )}
        <p><a href="${origin}/agencies">SEO Fix Kit for agencies</a></p>
      </section>`;

const listed = () =>
  [...AGENCY_TOOLS.map((tool) => ({ ...tool, ours: false })), { ...SEO_FIX_KIT_ENTRY, ours: true }].sort((a, b) =>
    a.name.localeCompare(b.name, "en")
  );

const sourceLine = (tool) => {
  const links = tool.sources.map(
    (source) =>
      `<a href="${escapeHtml(source.url)}" rel="nofollow noopener" target="_blank">${escapeHtml(source.label)}</a>`
  );
  const named = links.length > 1 ? `${links.slice(0, -1).join(", ")} and ${links.at(-1)}` : links[0];
  const dates = [...new Set(tool.sources.map((source) => source.checked))].map(checkedOn).join(" and ");
  return `<li><strong>${escapeHtml(tool.name)}:</strong> its own ${named}, checked on ${dates}.</li>`;
};

const leftOut = (origin) => {
  const names = AGENCY_TOOLS_LEFT_OUT;
  if (!names.length) return "";
  const many = names.length > 1;
  const named = many ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0];
  return `<p>${named} ${many ? "are" : "is"} popular with agencies too. We couldn't check ${many ? "their own pricing pages" : "its own pricing page"} on ${longDate(AGENCY_TOOLS_CHECKED)}, so ${many ? "they stay" : "it stays"} off this list until we can; our <a href="${origin}/vs">tool-by-tool comparisons</a> cover ${many ? "them" : "it"}.</p>`;
};

export function agencyToolsHtml(origin, { newLook = false } = {}, prices = {}) {
  const entries = listed();
  const count = AGENCY_TOOLS.length;
  return publicProductPageHtml({
    origin,
    path: AGENCY_TOOLS_PATH,
    title: "Best SEO tools for agencies, compared fairly",
    description: `${count} SEO tools agencies use on client sites, plus ours: who each suits, its starting price from its own pricing page, and where it beats SEO Fix Kit.`,
    eyebrow: "Compare",
    heading: "The best SEO tools for agencies",
    lead: `${count} tools agencies use to audit, fix and report on client sites, and ours. For each: who it suits, what it costs to start, and where it beats SEO Fix Kit.`,
    extraStyle: STYLE,
    body: `
      <p class="list-disclosure" id="disclosure"><strong>Disclosure:</strong> we make and sell SEO Fix Kit, one of the tools on this list, so we wrote it as an interested party. Every rival fact comes from that rival's own pages, linked under <a href="#sources">Sources</a> with the date we checked them.</p>
      <nav class="tool-index" aria-label="Tools on this list"><ol>${entries
        .map((tool) => `<li><a href="#${toolId(tool.name)}">${escapeHtml(tool.name)}</a></li>`)
        .join("")}</ol></nav>${entries
        .map((tool) => (tool.ours ? ourSection(origin, prices, newLook) : rivalSection(origin, tool, newLook)))
        .join("")}
      <section class="band" id="how-we-chose">
        <h2>How we chose</h2>
        <ul class="check-list">
          <li><strong>Tools agencies use on client sites</strong> for technical SEO audits, fixes or client reports, sold with a public price.</li>
          <li><strong>Only what each vendor says.</strong> Prices and features come from each rival's own pricing and product pages, read on ${longDate(AGENCY_TOOLS_CHECKED)}, not from review sites or our own tests of their products.</li>
          <li><strong>The lowest plan, billed monthly,</strong> before tax, as each pricing page lists it. Where a pricing page shows only an annual rate, as AgencyAnalytics' does, we say so.</li>
          <li><strong>Listed in alphabetical order,</strong> ours included, not ranked. Each entry says where that tool beats us.</li>
          <li><strong>Nobody paid to be listed,</strong> and none of these links earn us a commission.</li>
        </ul>
        ${leftOut(origin)}
      </section>
      <section class="band" id="sources">
        <h2>Sources</h2>
        <ul class="check-list">${AGENCY_TOOLS.map(sourceLine).join("")}</ul>
        <p>Prices change. Check each pricing page before you buy.</p>
      </section>
      <section class="band">
        <h2>Which to pick</h2>
        <p>Pick Ahrefs or Semrush if research data is the job, or SE Ranking for the same kind of work at a lower entry price. Pick AgencyAnalytics if cross-channel client reporting is the job. Pick Search Atlas if you want one suite for content, links, ads and automated on-page changes. Pick Alli AI if you want one install that applies rules across many client sites on any platform. Pick SEO Fix Kit if you want each fix proven by a rerun and shown in a report under your brand. See <a href="${origin}/agencies">SEO Fix Kit for agencies</a> or <a href="${origin}/vs">every comparison</a>.</p>
      </section>`,
    structuredData: [
      {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: "Best SEO tools for agencies",
        itemListOrder: "https://schema.org/ItemListUnordered",
        itemListElement: entries.map((tool, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: tool.name,
          url: `${origin}${AGENCY_TOOLS_PATH}#${toolId(tool.name)}`
        }))
      }
    ]
  });
}
