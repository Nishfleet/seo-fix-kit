import { CITATION_DIRECTORIES } from "./citation-directories.js";
import { registrableDomain } from "./link-graph.js";
import { normalizeName } from "./local-rank-grid.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {ReturnType<typeof import("./local-rank-grid.js").rivalProfiles>[number]} RivalProfile */
/** @typedef {(typeof CITATION_DIRECTORIES)[number]} CitationDirectory */
/** @typedef {CitationDirectory & { status: string, url?: string, nap?: string }} CitationCheck */
/** @typedef {{ domain: string, name: string, rivals: string[], count: number, example: string, submit: string }} CitationGapSource */
/** @typedef {{ status?: string, directories?: CitationCheck[], gap?: { status?: string, sources?: CitationGapSource[] } | null }} LocalCitations */
/** @typedef {{ name?: string, listedName?: string, phone?: string, address?: string, category?: string, website?: string, rating?: number | null, ratingCount?: number | null }} GridOwnBusiness */
/** @typedef {{ status?: string, business?: GridOwnBusiness | null, rivals?: RivalProfile[] | null }} PackGrid */
/** @typedef {{ businessName?: string, phone?: string, address?: string }} PackLocalSeo */
/** @typedef {Omit<NonNullable<ReturnType<typeof buildLocalSeoPack>>, "findings">} LocalSeoPackCore */

/** @param {unknown} value */
const digits = (value) => String(value || "").replace(/\D/g, "");
const PHONE_IN_TEXT = /(?:\+?\d[\d\s().-]{7,}\d)/g;

/** @param {unknown} [address] */
export function cityOf(address = "") {
  const parts = String(address)
    .split(",")
    .map((part) => part.replace(/\d+/g, "").trim())
    .filter(Boolean);
  if (parts.length >= 3)
    return (
      parts
        .at(-2)
        ?.replace(/\b[A-Z]{2}\b/g, "")
        .trim() || parts.at(-3)
    );
  return parts.length === 2 ? parts[1].replace(/\b[A-Z]{2}\b/g, "").trim() : "";
}

/** @param {PackLocalSeo} localSeo @param {string} domain */
export function citationQuery(localSeo, domain) {
  const city = cityOf(localSeo.address);
  return [`"${localSeo.businessName}"`, city, `site:${domain}`].filter(Boolean).join(" ");
}

/** @param {{ url?: string, title?: string, snippet?: string }[] | null | undefined} organic @param {string} domain @param {PackLocalSeo} localSeo */
export function citationResult(organic, domain, localSeo) {
  const name = normalizeName(localSeo.businessName);
  const hit = (organic || []).find(
    (row) => registrableDomain(row.url) === domain && name && normalizeName(row.title).includes(name)
  );
  if (!hit) return { status: "missing" };
  const ours = digits(localSeo.phone).slice(-7);
  const phones = (`${hit.title} ${hit.snippet}`.match(PHONE_IN_TEXT) || []).map(digits).filter((d) => d.length >= 7);
  let nap = "unknown";
  if (ours && phones.some((phone) => phone.endsWith(ours))) nap = "match";
  else if (ours && phones.length) nap = "phone-differs";
  return { status: "listed", url: hit.url, nap };
}

/** @param {(number | null | undefined)[]} values */
function median(values) {
  const sorted = values
    .filter(
      /** @returns {value is number} */
      (value) => Number.isFinite(value)
    )
    .sort((a, b) => a - b);
  if (!sorted.length) return null;
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
}

/** @param {GridOwnBusiness | null | undefined} business @param {RivalProfile[] | null | undefined} rivals */
export function reviewGap(business, rivals) {
  const leaders = (rivals || []).slice(0, 3).filter(
    /** @returns {rival is RivalProfile & { ratingCount: number }} */
    (rival) => Number.isFinite(rival.ratingCount)
  );
  if (!leaders.length || !business) return null;
  const yours = Number.isFinite(business.ratingCount)
    ? /** @type {number} isFinite checked */ (business.ratingCount)
    : 0;
  const most = Math.max(...leaders.map((rival) => rival.ratingCount));
  return {
    yours,
    yourRating: business.rating ?? null,
    leaderMedian: median(leaders.map((rival) => rival.ratingCount)),
    leaderMost: most,
    target: Math.max(yours, most + 1),
    behind: yours <= most,
    leaders: leaders.map(({ name, rating, ratingCount, points }) => ({ name, rating, ratingCount, points }))
  };
}

/** @param {RivalProfile[] | null | undefined} rivals */
function topCategory(rivals) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const rival of rivals || []) {
    if (rival.category) counts.set(rival.category, (counts.get(rival.category) || 0) + 1);
  }
  const [best] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  return best ? { category: best[0], count: best[1] } : null;
}

/** @param {number} count @param {string} word */
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** @param {LocalSeoPackCore} pack @param {string} host @returns {AuditFinding[]} */
function listingFindings(pack, host) {
  const findings = [];
  const { citations, reviews, profile } = pack;
  const missingKey = citations.missing.filter((row) => row.tier === 1);
  if (missingKey.length) {
    findings.push({
      type: "issue",
      severity: missingKey.length >= 3 ? "warning" : "notice",
      title: `Your business is missing from ${`${missingKey.length} key ${missingKey.length === 1 ? "directory" : "directories"}`}`,
      why: "Google checks your name, address and phone against well-known directories to trust where you are. Local businesses that rank in the map pack are usually listed on the main ones, with the same details everywhere.",
      evidence: `No listing found for "${pack.businessName}" on ${missingKey.map((row) => row.name).join(", ")}.`,
      fix: "Create a free listing on each one, using exactly the same name, address, phone and website. citations.csv in your fix files has each link with your details filled in, most important first.",
      acceptance: "A rerun finds a listing on each of these directories.",
      workType: "listing",
      effort: missingKey.length > 5 ? "half a day" : "1 hour"
    });
  }
  const differs = citations.listed.filter((row) => row.nap === "phone-differs");
  if (differs.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: `${plural(differs.length, "directory listing")} ${forCount(differs.length, "shows", "show")} a different phone number`,
      why: "Different phone numbers across directories make Google less sure the listings are the same business, which weakens all of them.",
      evidence: differs.map((row) => `${row.name}: ${row.url}`).join("; "),
      fix: `Update each listing to ${pack.phone}, the number on your site.`,
      acceptance: "A rerun shows your phone number on each of these listings.",
      workType: "listing",
      effort: "30 min"
    });
  }
  const shared = (citations.gap?.sources || []).filter((row) => row.count >= 2);
  if (shared.length) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: `${plural(shared.length, "site")} list${shared.length === 1 ? "s" : ""} the businesses beating you on Maps, but not you`,
      why: "Local directories, trade bodies and city sites that list several of your Maps rivals are the citations Google already trusts for your area. A fixed directory list misses most of them.",
      evidence: shared
        .slice(0, 8)
        .map((row) => `${row.name}: ${row.rivals.join(", ")}`)
        .join("; "),
      fix: "Add your business to each site with the same name, address, phone and website. citations.csv in your fix files lists them, most used by rivals first, with an example rival listing to copy.",
      acceptance: "A rerun no longer lists these sites as gaps.",
      workType: "listing",
      effort: shared.length > 5 ? "half a day" : "1 hour"
    });
  }
  if (reviews?.behind) {
    const leaders = reviews.leaders.map((row) => `${row.name} ${row.ratingCount}`).join(", ");
    findings.push({
      type: "issue",
      severity: "warning",
      title: `The businesses that take the map pack have more Google reviews than you (${reviews.yours} vs ${reviews.leaderMost})`,
      why: "Review count and rating are among the strongest signals for the local map pack, and they are what people compare before they call.",
      evidence: `You have ${plural(reviews.yours, "review")}${reviews.yourRating ? ` (${reviews.yourRating} ${forCount(reviews.yourRating, "star", "stars")})` : ""}. The businesses that take the top 3 most often around you: ${leaders}.`,
      fix: `Aim for ${reviews.target} ${forCount(reviews.target, "review", "reviews")}: ask every happy customer for a review right after the job with a direct link, reply to every review, and never offer anything in return for one.`,
      acceptance: `Your listing has ${reviews.target} or more Google reviews.`,
      source: "https://support.google.com/business/answer/3474122",
      workType: "listing",
      effort: "ongoing"
    });
  }
  if (profile.listedName && !profile.nameMatches) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Your Google Maps listing uses a different name from your business",
      why: "Google matches your listing, site and directories by name. One name everywhere, the one on your signage and paperwork, makes them add up.",
      evidence: `Google Maps shows "${profile.listedName}"; you entered "${pack.businessName}".`,
      fix: "Use your real-world business name, the same, on your Business Profile, your site and every directory. Don't add keywords or places that are not part of the legal or trading name: Google suspends listings for that.",
      acceptance: "The listing name and the name on your site match.",
      source: "https://support.google.com/business/answer/3038177",
      workType: "listing",
      effort: "10 min"
    });
  }
  if (profile.leaderCategory && profile.category && profile.category !== profile.leaderCategory.category) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: `The local leaders use the category "${profile.leaderCategory.category}"`,
      why: "Your primary category is one of the biggest factors in which searches your listing shows for.",
      evidence: `Your listing's category is "${profile.category}". ${profile.leaderCategory.count} of the businesses that take the top 3 around you ${forCount(profile.leaderCategory.count, "uses", "use")} "${profile.leaderCategory.category}".`,
      fix: `If it describes your main service, make "${profile.leaderCategory.category}" your primary category in the report's Business Profile editor (Primary category keeps "${profile.category}" as an additional one). If it's only a side service, add it under Additional categories instead.`,
      acceptance: "Your primary category matches your main service.",
      source: "https://support.google.com/business/answer/7249669",
      workType: "listing",
      effort: "5 min"
    });
  }
  if (profile.website && host && registrableDomain(profile.website) !== registrableDomain(`https://${host}/`)) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Your Google Maps listing links to a different website",
      why: "The website on your listing is how Google ties your map ranking and reviews to this site.",
      evidence: `The listing links to ${profile.website}.`,
      fix: `In Google Business Profile, set the website to https://${host}/.`,
      acceptance: "The listing's website is on this domain.",
      source: "https://support.google.com/business/answer/3039617",
      workType: "listing",
      effort: "5 min"
    });
  }
  return findings;
}

/** @param {{ grid?: PackGrid | null, citations?: LocalCitations | null, localSeo?: PackLocalSeo, host?: string }} [input] */
export function buildLocalSeoPack({ grid = null, citations = null, localSeo = {}, host = "" } = {}) {
  const gridReady = grid?.status === "ready";
  const citationsReady = citations?.status === "ready";
  if (!gridReady && !citationsReady) return null;
  const byId = new Map(CITATION_DIRECTORIES.map((row) => [row.id, row]));
  const rows = citationsReady
    ? /** @type {CitationCheck[]} a ready check lists every directory */ (citations.directories).map((row) => ({
        ...byId.get(row.id),
        ...row
      }))
    : [];
  const business = gridReady ? grid.business : null;
  const rivals = gridReady ? grid.rivals || [] : [];
  const pack = {
    status: "ready",
    businessName: localSeo.businessName || business?.name || "",
    phone: localSeo.phone || business?.phone || "",
    address: localSeo.address || business?.address || "",
    citations: {
      checked: rows.filter((row) => row.status !== "unchecked").length,
      listed: rows.filter((row) => row.status === "listed"),
      missing: rows.filter((row) => row.status === "missing"),
      unchecked: rows.filter((row) => row.status === "unchecked"),
      gap: citationsReady && citations.gap?.status === "ready" ? citations.gap : null
    },
    reviews: gridReady ? reviewGap(business, rivals) : null,
    profile: {
      listedName: business?.listedName || "",
      nameMatches: business ? normalizeName(business.listedName) === normalizeName(localSeo.businessName) : true,
      category: business?.category || "",
      leaderCategory: topCategory(rivals.slice(0, 3)),
      website: business?.website || "",
      rating: business?.rating ?? null,
      ratingCount: business?.ratingCount ?? null
    }
  };
  const packed = /** @type {typeof pack & { findings?: AuditFinding[] }} the findings are added next */ (pack);
  packed.findings = listingFindings(pack, host);
  return packed;
}

/** @param {ReturnType<typeof buildLocalSeoPack> | undefined} pack @param {{ website?: string, description?: string }} [details] */
export function citationChecklistRows(pack, { website = "", description = "" } = {}) {
  if (!pack?.citations) return [];
  /** @type {Record<string, number>} */
  const order = { missing: 0, unchecked: 1, listed: 2 };
  const all = [...pack.citations.missing, ...pack.citations.unchecked, ...pack.citations.listed].sort(
    (a, b) => order[a.status] - order[b.status] || a.tier - b.tier
  );
  return [
    [
      "Priority",
      "Directory",
      "Status",
      "Listing",
      "Where to add or edit it",
      "Name",
      "Address",
      "Phone",
      "Website",
      "Category",
      "Description"
    ],
    ...all.map((row, index) => [
      index + 1,
      row.name,
      row.status === "listed"
        ? row.nap === "phone-differs"
          ? "Listed, phone differs"
          : "Listed"
        : row.status === "missing"
          ? "Missing"
          : "Check by hand",
      row.url || "",
      row.submit,
      pack.businessName,
      pack.address,
      pack.phone,
      website,
      pack.profile.category,
      description
    ]),
    ...(pack.citations.gap?.sources || []).map((row, index) => [
      all.length + index + 1,
      row.name,
      `Rivals listed, you're not (${row.rivals.join(", ")})`,
      row.example,
      row.submit || `https://${row.domain}/`,
      pack.businessName,
      pack.address,
      pack.phone,
      website,
      pack.profile.category,
      description
    ])
  ];
}

/** @param {ReturnType<typeof buildLocalSeoPack> | undefined} pack */
export function localSeoPackTeaser(pack) {
  if (pack?.status !== "ready") return null;
  return {
    status: "locked",
    missing: pack.citations.missing.length,
    reviewTarget: pack.reviews?.behind ? pack.reviews.target : null
  };
}
