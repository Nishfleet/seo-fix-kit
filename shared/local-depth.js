import { isListingProblem, listingStatusFindings } from "./gbp-status.js";
import { profileActionChecks, profileActionFindings, profileActions } from "./profile-actions.js";
import { performanceFindings } from "./gbp-performance.js";
import { normalizeName, ownTopSpot, sameBusiness } from "./local-rank-grid.js";
import { isLocalBusinessType } from "./local-business-types.js";
import { forCount } from "./for-count.js";

/** @typedef {import("./audit/types").AuditFinding} AuditFinding */
/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").GoogleLocation} GoogleLocation */
/** @typedef {import("./audit/types").LocalBusinessSchema} LocalBusinessSchema */
/** @typedef {import("./audit/types").SchemaAddress} SchemaAddress */
/** @typedef {import("./audit/types").SchemaNap} SchemaNap */
/** @typedef {import("./aeo-signals.js").SchemaNode} SchemaNode */
/** @typedef {import("./gbp-status.js").ListingStatusRow} ListingStatusRow */
/** @typedef {import("./gbp-performance.js").PerformanceSummary} PerformanceSummary */
/** @typedef {import("./profile-actions.js").ActionListing} ActionListing */
/** @typedef {import("./local-rank-grid.js").GridPlace} GridPlace */
/** @typedef {{ name?: string, listedName?: string, cid?: unknown, placeId?: unknown, phone?: string, website?: string, address?: string, category?: string, ratingCount?: unknown }} GridOwner */
/** @typedef {{ row: number, col: number, rank: number | null, top3?: string[] }} GridCell */
/** @typedef {{ keyword: string, cells: GridCell[], summary: ReturnType<typeof import("./local-rank-grid.js").keywordGridSummary> }} GridKeyword */
/** @typedef {ReturnType<typeof sameAddressBusinesses>[number]} SameAddressRow */
/** @typedef {{ status?: string, checkedAt?: string, business?: GridOwner, keywords: GridKeyword[], sameAddress?: SameAddressRow[], rivals?: ({ name?: string, ratingCount?: unknown } | null)[] }} RankGrid */
/** @typedef {NonNullable<ReturnType<typeof gridSnapshot>>} GridSnapshot */
/** @typedef {{ streetAddress?: unknown, postalCode?: unknown, addressLocality?: unknown }} SchemaValue */
/** @typedef {{ source: string, name: string, phone: string, website: string, address: string, category: string, hours?: string }} ProfileSnapshot */
/** @typedef {{ yours: number | null, rivals: { name: string, count: number | null }[] }} ReviewCounts */
/** @typedef {{ checkedAt?: string, reviews?: Partial<ReviewCounts> | null }} DepthHistoryRow */
/** @typedef {{ prompt: string, engine: string, named: boolean, citesSite?: boolean, rivalsNamed: string[], excerpt?: string }} AiAnswerRow */
/** @typedef {{ checkedAt?: string, prompts?: AiAnswerRow[] }} AiAnswers */
/** @typedef {{ count: number, latest?: string }} ListingMedia */
/** @typedef {{ businessType?: string, places?: { placeInfos?: ({ placeName?: string } | null)[] } }} ServiceArea */
/** @typedef {GoogleLocation & ActionListing & { serviceItems?: unknown[], attributeCount?: number | null, media?: ListingMedia | null, posts?: { latest?: string } | null, performance?: PerformanceSummary | null, serviceArea?: ServiceArea }} DepthListing */

const HQ_NAME = /\b(head\s*office|headquarters|head quarters|hq|main office|registered office)\b/i;

const DAY_MS = 86_400_000;
/** @type {Record<string, string>} */
const STREET_WORDS = {
  street: "st",
  avenue: "ave",
  road: "rd",
  boulevard: "blvd",
  drive: "dr",
  lane: "ln",
  court: "ct",
  place: "pl",
  square: "sq",
  highway: "hwy",
  parkway: "pkwy",
  north: "n",
  south: "s",
  east: "e",
  west: "w"
};
const UNIT_WORDS = /\b(suite|ste|unit|apt|apartment|floor|fl|room|rm|building|bldg)\b.*$/;
/** @param {number} count @param {string} word */
const plural = (count, word, many = `${word}s`) => `${count} ${count === 1 ? word : many}`;
/** @param {number} part @param {number} whole */
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

/** @param {string | null} [address] */
export function streetKey(address = "") {
  const line = String(address || "")
    .split(",")[0]
    .toLowerCase()
    .replace(/#.*$/, "")
    .replace(/[^a-z0-9 ]+/g, " ")
    .replace(UNIT_WORDS, "")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => STREET_WORDS[word] || word);
  return line.length >= 2 && /\d/.test(line.join(" ")) ? line.join(" ") : "";
}

/** @param {(GridPlace | null)[]} [places] @param {GridOwner} [business] */
export function sameAddressBusinesses(places = [], business = {}) {
  const key = streetKey(business.address);
  if (!key) return [];
  /** @type {Map<unknown, { name: string, category: string, sameCategory: boolean }>} */
  const seen = new Map();
  for (const place of places) {
    if (!place?.title || streetKey(place.address) !== key) continue;
    if (sameBusiness(place, business)) continue;
    const id = place.cid || normalizeName(place.title);
    if (!seen.has(id)) {
      seen.set(id, {
        name: place.title,
        category: place.category || "",
        sameCategory: Boolean(place.category && business.category && place.category === business.category)
      });
    }
  }
  return [...seen.values()].sort((a, b) => Number(b.sameCategory) - Number(a.sameCategory)).slice(0, 10);
}

/** @param {RankGrid | null | undefined} grid */
export function shareOfLocalVoice(grid) {
  if (grid?.status !== "ready") return null;
  const keywords = grid.keywords.map((row) => {
    const known = row.cells.filter((cell) => cell.rank !== null);
    /** @type {Map<string, number>} */
    const leaders = new Map();
    for (const cell of known) {
      const own = ownTopSpot(cell);
      for (const [index, name] of (cell.top3 || []).entries()) {
        if (index === own) continue;
        leaders.set(name, (leaders.get(name) || 0) + 1);
      }
    }
    const [top] = [...leaders.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    return {
      keyword: row.keyword,
      points: known.length,
      share: pct(row.summary.top3, known.length),
      topCompetitor: top ? { name: top[0], share: pct(top[1], known.length) } : null,
      cells: known.map((cell) => {
        const leader = (cell.top3 || [])[0] || "";
        return {
          row: cell.row,
          col: cell.col,
          rank: cell.rank,
          leader: leader && cell.rank !== 1 ? leader : ""
        };
      })
    };
  });
  const points = keywords.reduce((sum, row) => sum + row.points, 0);
  const top3 = grid.keywords.reduce((sum, row) => sum + row.summary.top3, 0);
  return { share: pct(top3, points), points, keywords };
}

/** @param {RankGrid | null | undefined} grid */
export function gridSnapshot(grid) {
  if (grid?.status !== "ready") return null;
  return {
    checkedAt: grid.checkedAt,
    keywords: grid.keywords.map((row) => ({
      keyword: row.keyword,
      top3: row.summary.top3,
      points: row.summary.points,
      averageRank: row.summary.averageRank,
      ranks: row.cells.map((cell) => /** @type {[number, number, number | null]} */ ([cell.row, cell.col, cell.rank]))
    }))
  };
}

/** @param {{ site?: string, checkedAt?: string, profile?: { reviews?: Partial<ReviewCounts> | null } | null, grid?: { keywords?: { keyword?: string, points?: unknown, top3?: unknown, averageRank?: unknown }[] } | null }} [snapshot] */
export function localSnapshotRows({ site = "", checkedAt = "", profile = null, grid = null } = {}) {
  const base = {
    checked_at: String(checkedAt),
    site: String(site || "").replace(/^www\./, ""),
    reviews: Number.isFinite(profile?.reviews?.yours) ? /** @type {number} */ (profile?.reviews?.yours) : null
  };
  const keywords = grid?.keywords || [];
  if (!keywords.length)
    return profile?.reviews
      ? [{ ...base, keyword: "", points: 0, top_three: 0, top_three_share: null, average_rank: null }]
      : [];
  return keywords.map((item) => {
    const points = Number(item.points) || 0;
    const top = Number(item.top3) || 0;
    return {
      ...base,
      keyword: String(item.keyword || ""),
      points,
      top_three: top,
      top_three_share: points ? Math.round((top / points) * 1000) / 1000 : null,
      average_rank: Number(item.averageRank) > 0 ? Number(item.averageRank) : null
    };
  });
}

/** @param {GridSnapshot | null} current @param {GridSnapshot | null | undefined} previous */
export function compareGridRuns(current, previous) {
  if (!current || !previous?.keywords?.length) return null;
  const before = new Map(previous.keywords.map((row) => [row.keyword, row]));
  const rows = [];
  for (const row of current.keywords) {
    const old = before.get(row.keyword);
    if (!old) continue;
    const oldRanks = new Map(old.ranks.map(([r, c, rank]) => [`${r}:${c}`, rank]));
    let better = 0;
    let worse = 0;
    for (const [r, c, rank] of row.ranks) {
      const was = oldRanks.get(`${r}:${c}`);
      if (rank === null || was === null || was === undefined) continue;
      const now = rank > 0 ? rank : 21;
      const then = was > 0 ? was : 21;
      if (now < then) better += 1;
      else if (now > then) worse += 1;
    }
    rows.push({
      keyword: row.keyword,
      shareNow: pct(row.top3, row.points),
      shareBefore: pct(old.top3, old.points),
      averageNow: row.averageRank,
      averageBefore: old.averageRank,
      better,
      worse
    });
  }
  return rows.length ? { since: previous.checkedAt, keywords: rows } : null;
}

/** @type {ReadonlyArray<readonly [Exclude<keyof ProfileSnapshot, "source">, string]>} */
const PROFILE_FIELDS = [
  ["name", "name"],
  ["phone", "phone"],
  ["website", "website"],
  ["address", "address"],
  ["category", "primary category"],
  ["hours", "opening hours"]
];

/** @param {import("./audit/types").HoursPeriod[]} [periods] */
const hoursKey = (periods = []) =>
  periods
    .map((period) =>
      [
        period.openDay,
        period.openTime?.hours ?? 0,
        period.openTime?.minutes ?? 0,
        period.closeDay,
        period.closeTime?.hours ?? 0,
        period.closeTime?.minutes ?? 0
      ].join(".")
    )
    .sort()
    .join(" ");

/** @param {{ listing?: GoogleLocation | null, business?: GridOwner | null }} [sources] @returns {ProfileSnapshot | null} */
export function profileSnapshot({ listing = null, business = null } = {}) {
  if (listing) {
    return {
      source: "business-profile",
      name: String(listing.title || ""),
      phone: String(listing.phoneNumbers?.primaryPhone || ""),
      website: String(listing.websiteUri || ""),
      address: [
        ...(listing.storefrontAddress?.addressLines || []),
        listing.storefrontAddress?.locality,
        listing.storefrontAddress?.postalCode
      ]
        .filter(Boolean)
        .join(", "),
      category: String(listing.categories?.primaryCategory?.displayName || ""),
      hours: hoursKey(listing.regularHours?.periods || [])
    };
  }
  if (business) {
    return {
      source: "maps",
      name: String(business.listedName || ""),
      phone: String(business.phone || ""),
      website: String(business.website || ""),
      address: String(business.address || ""),
      category: String(business.category || "")
    };
  }
  return null;
}

/** @param {string} field @param {unknown} value */
const comparable = (field, value) =>
  field === "phone"
    ? String(value || "").replace(/\D/g, "")
    : field === "website"
      ? String(value || "")
          .toLowerCase()
          .replace(/^https?:\/\/(www\.)?/, "")
          .replace(/\/$/, "")
      : normalizeName(value);

/** @param {ProfileSnapshot | null} current @param {ProfileSnapshot | null | undefined} previous */
export function profileChanges(current, previous) {
  if (!current || !previous || current.source !== previous.source) return [];
  return PROFILE_FIELDS.filter(
    ([field]) =>
      field in current &&
      field in previous &&
      previous[field] &&
      comparable(field, current[field]) !== comparable(field, previous[field])
  ).map(([field, label]) => ({
    field,
    label,
    before: field === "hours" ? "" : previous[field],
    after: field === "hours" ? "" : current[field]
  }));
}

/** @param {DepthListing | null | undefined} listing */
export function askMapsReadiness(listing, now = Date.now()) {
  if (!listing) return null;
  const description = String(listing.profile?.description || "").trim();
  const services = (listing.serviceItems || []).length;
  const attributes = listing.attributeCount ?? null;
  const media = listing.media || null;
  const posts = listing.posts || null;
  const reviews = listing.reviews?.reviews || [];
  const replied = reviews.filter((review) => review.replied).length;
  const total = listing.reviews?.totalReviewCount || reviews.length;
  /** @param {string | undefined} stamp */
  const daysSince = (stamp) => {
    const time = Date.parse(stamp || "");
    return Number.isFinite(time) ? Math.floor((now - time) / DAY_MS) : Infinity;
  };
  const checks = [
    {
      key: "description",
      label: "A full description",
      ok: description.length >= 250,
      detail: description
        ? `${description.length} ${forCount(description.length, "character", "characters")}; Ask Maps quotes it, so say what you do, for whom and where in 250 to 750.`
        : "No description."
    },
    {
      key: "categories",
      label: "Extra categories",
      ok: (listing.categories?.additionalCategories || []).length > 0,
      detail: `${plural((listing.categories?.additionalCategories || []).length, "additional category", "additional categories")}.`
    },
    {
      key: "services",
      label: "Services listed",
      ok: services >= 3,
      detail: `${plural(services, "service")} on the profile; Ask Maps answers "do they do X" from this list.`
    },
    {
      key: "hours",
      label: "Opening hours",
      ok: Boolean(listing.regularHours?.periods?.length),
      detail: listing.regularHours?.periods?.length ? "Regular hours set." : "No regular hours."
    },
    {
      key: "attributes",
      label: "Attributes",
      ok: attributes === null ? null : attributes >= 5,
      detail:
        attributes === null
          ? "Not readable."
          : `${plural(attributes, "attribute")} set (accessibility, payments, amenities and the like).`
    },
    {
      key: "photos",
      label: "Recent photos",
      ok: media === null ? null : media.count >= 10 && daysSince(media.latest) <= 90,
      detail:
        media === null
          ? "Not readable."
          : `${plural(media.count, "photo")}${media.latest ? `, newest ${daysSince(media.latest)} ${forCount(daysSince(media.latest), "day", "days")} old` : ""}.`
    },
    {
      key: "updates",
      label: "Updates posted",
      ok: posts === null ? null : daysSince(posts.latest) <= 30,
      detail:
        posts === null
          ? "Not readable."
          : posts.latest
            ? `Last Update ${daysSince(posts.latest)} ${forCount(daysSince(posts.latest), "day", "days")} ago.`
            : "No Updates posted."
    },
    {
      key: "reviews",
      label: "Reviews answered",
      ok: total >= 10 && (!reviews.length || replied / reviews.length >= 0.8),
      detail: `${plural(total, "review")}, ${pct(replied, reviews.length)}% of the latest ${reviews.length} answered.`
    }
  ];
  checks.push(...profileActionChecks(profileActions(listing)));
  const known = checks.filter((check) => check.ok !== null);
  return { score: pct(known.filter((check) => check.ok).length, known.length), checks };
}

export const GATING = [
  /\bif (?:you(?:'re| are| were)|you had) (?:happy|satisfied|pleased|delighted|a (?:great|good|positive|5[- ]star|five[- ]star) experience)[^.!?]{0,160}\b(?:review|rate us)/i,
  /\b(?:not (?:happy|satisfied)|unhappy|dissatisfied|negative experience|less than (?:5|five)[- ]stars?|anything less)[^.!?]{0,160}\b(?:contact|email|call|tell|let) us\b/i
];
const REWARD = String.raw`(?:\d+% off|a discount|discounts?|gift cards?|a coupon|coupons?|vouchers?|a (?:free gift|freebie)|prize draw|entry into|rewards?|(?:loyalty |bonus )?points)`;
export const INCENTIVE = [
  new RegExp(
    String.raw`\b(?:leave|write|post|give|submit)(?: us)? an? (?:\w+ )?review[^.!?]{0,60}\b(?:and|to) (?:get|receive|earn|win|be entered)\b[^.!?]{0,30}\b${REWARD}`,
    "i"
  ),
  new RegExp(
    String.raw`\b(?:get|receive|earn|win)\b[^.!?]{0,30}\b${REWARD}[^.!?]{0,30}\b(?:for|when you|if you)\b(?: (?:leave|leaving|write|writing|post|posting|submit|submitting))?[^.!?]{0,30}\breview\b`,
    "i"
  )
];
export const FIVE_STAR = /\b(?:leave|give|write)(?: us)? an? (?:5|five)[- ]star review\b/i;
const TELL = String.raw`\b(?:mention(?:s|ing)?|includ(?:e|es|ing)|nam(?:e|es|ing)|say|use|talk about|describe|refer to|shout[- ]?out(?: to)?|give (?:a )?shout[- ]?out to)\b`;
const STAFF = String.raw`\b(?:by name|(?:our |the |your )?(?:staff|team members?|employees?|technicians?|techs?|stylists?|servers?|(?:sales )?reps?|agents?|advisors?|therapists?|nurses?|dentists?|doctors?|drivers?|installers?|plumbers?|electricians?|who (?:helped|served|worked with) you))\b`;
const TOPIC = String.raw`\b(?:key ?words?|search terms?|(?:the |our )?services?(?: you (?:got|received|had|used))?|our (?:\w+ ){0,3}(?:service|services|products?|treatments?|repairs?)|(?:the |your |our )?(?:city|town|neighbou?rhood|suburb|area|location)(?: name)?|where you live|where we are)\b`;
const ASKED = String.raw`\b(?:your|a)(?: \w+)? review\b`;
/** @param {string} part */
const NEAR = (part) =>
  String.raw`${ASKED}[^.!?]{0,120}${TELL}[^.!?]{0,60}${part}|${TELL}[^.!?]{0,60}${part}[^.!?]{0,120}${ASKED}`;
export const DIRECTION = [
  new RegExp(NEAR(STAFF), "i"),
  new RegExp(NEAR(TOPIC), "i"),
  /\b(?:[Mm]ention(?:s|ing)?|[Nn]ame|[Ss]hout[- ]?out to)\s+(?!(?:Google|Facebook|Yelp|Trustpilot|Tripadvisor|Us|It|Them|This|That|Your|Our|The|What|How|Why|Anything|Everything)\b)[A-Z][a-z]{1,20}\b[^.!?]{0,80}\b(?:your|a)(?: \w+)? review\b|\b(?:[Yy]our|[Aa])(?: \w+)? review\b[^.!?]{0,80}\b(?:[Mm]ention(?:s|ing)?|[Nn]ame|[Ss]hout[- ]?out to)\s+(?!(?:Google|Facebook|Yelp|Trustpilot|Tripadvisor|Us|It|Them|This|That|Your|Our|The|What|How|Why|Anything|Everything)\b)[A-Z][a-z]{1,20}\b/
];

/** @param {string} text @param {RegExp} pattern */
function quote(text, pattern) {
  const match = pattern.exec(text);
  if (!match) return "";
  const start = Math.max(0, match.index - 20);
  return text
    .slice(start, match.index + match[0].length + 20)
    .replace(/\s+/g, " ")
    .trim();
}

/** @param {AuditPage[]} [pages] */
export function reviewGatingFindings(pages = []) {
  /** @type {Record<"gating" | "incentive" | "fiveStar" | "direction", { url?: string, quote: string }[]>} */
  const hits = { gating: [], incentive: [], fiveStar: [], direction: [] };
  for (const page of pages) {
    const text = page.rendered?.bodyText || page.static?.bodyText || "";
    if (!text || !/review|rate us/i.test(text)) continue;
    const gate = GATING.every((pattern) => pattern.test(text)) ? quote(text, GATING[0]) : "";
    if (gate) hits.gating.push({ url: page.url, quote: gate });
    const pattern = INCENTIVE.find((item) => item.test(text));
    if (pattern) hits.incentive.push({ url: page.url, quote: quote(text, pattern) });
    if (!gate && FIVE_STAR.test(text)) hits.fiveStar.push({ url: page.url, quote: quote(text, FIVE_STAR) });
    const steer = DIRECTION.find((item) => item.test(text));
    if (steer) hits.direction.push({ url: page.url, quote: quote(text, steer) });
  }
  /** @param {{ url?: string, quote: string }[]} rows */
  const evidence = (rows) =>
    rows
      .slice(0, 3)
      .map((row) => `${row.url}: "${row.quote}"`)
      .join("; ");
  const findings = [];
  if (hits.gating.length) {
    findings.push({
      type: "issue",
      severity: "critical",
      title: "Your site only asks happy customers for reviews",
      why: "Steering unhappy customers away from public reviews is review gating. Google's policy forbids it and can remove your reviews, and the US FTC rule on fake reviews (16 CFR 465) treats it as review suppression, with fines per violation.",
      evidence: evidence(hits.gating),
      fix: "Ask every customer for a review in the same way, whatever their experience. Offer a support contact as well, never instead of the review link.",
      acceptance: "No page sends unhappy customers somewhere other than the review link.",
      source: "https://support.google.com/contributionpolicy/answer/7400114",
      workType: "content",
      effort: "15 min"
    });
  }
  if (hits.incentive.length) {
    findings.push({
      type: "issue",
      severity: "critical",
      title: "Your site offers a reward for reviews",
      why: "Google removes incentivised reviews and can restrict the listing, and the FTC rule bans rewards that depend on the review being positive.",
      evidence: evidence(hits.incentive),
      fix: "Remove the reward from every review request. You can still ask for reviews, just with nothing in return.",
      acceptance: "No page ties a discount, gift or entry to leaving a review.",
      source: "https://support.google.com/contributionpolicy/answer/7400114",
      workType: "content",
      effort: "15 min"
    });
  }
  if (hits.fiveStar.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Your site asks for 5-star reviews",
      why: "Asking for a particular rating is selective soliciting under Google's review policy, and it reads as pressure to customers.",
      evidence: evidence(hits.fiveStar),
      fix: 'Ask for "a review" or "your honest feedback" instead of a star rating.',
      acceptance: "No page asks for a specific star rating.",
      source: "https://support.google.com/contributionpolicy/answer/7400114",
      workType: "content",
      effort: "10 min"
    });
  }
  if (hits.direction.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Your site tells customers what to write in reviews",
      why: "Since April 2026 Google's review policy treats asking customers to name a staff member, or to mention keywords, services or places, as rating manipulation. Those reviews can be removed and the profile restricted.",
      evidence: evidence(hits.direction),
      fix: "Ask for an honest review in the customer's own words. Don't suggest names, services, keywords or places to include.",
      acceptance: "No page asks reviewers to mention staff names, services, keywords or places.",
      source: "https://support.google.com/contributionpolicy/answer/7400114",
      workType: "content",
      effort: "10 min"
    });
  }
  return findings;
}

/** @param {unknown[]} [keywords] */
export function localAiPrompts(keywords = [], city = "", cap = 2) {
  if (!city) return [];
  return [...new Set(keywords.map((keyword) => String(keyword || "").trim()).filter(Boolean))]
    .slice(0, cap)
    .map((keyword) =>
      new RegExp(`\\b${city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(keyword)
        ? `Who are the best ${keyword}?`
        : `Who are the best ${keyword} in ${city}?`
    );
}

export function namedInAnswer(text = "", name = "") {
  const haystack = ` ${normalizeName(text)} `;
  const needle = normalizeName(name);
  return Boolean(needle && haystack.includes(` ${needle} `));
}

/** @param {Omit<NonNullable<ReturnType<typeof buildLocalDepth>>, "findings">} depth @param {string} host */
function depthFindings(depth, host) {
  const findings = [];
  const { askMaps, sameAddress, aiAnswers, changes, googleUpdated, voice } = depth;
  if (askMaps && askMaps.score < 80) {
    const missing = askMaps.checks.filter((check) => check.ok === false);
    findings.push({
      type: "issue",
      severity: askMaps.score < 50 ? "warning" : "notice",
      title: `Your Google profile is ${askMaps.score}% ready for Ask Maps`,
      why: "Google Maps now answers questions with Gemini (Ask Maps) from your profile's description, services, attributes, photos, Updates and reviews. Missing details mean it answers from other sites, or names a competitor.",
      evidence: missing.map((check) => `${check.label}: ${check.detail}`).join(" "),
      fix: "Fill in each missing part from the Local depth panel: a 250 to 750 character description, every service you offer and the attributes that apply (Edit your Business Profile), fresh photos, a weekly Update (Google posts), and a reply to every review.",
      acceptance: "A rerun scores the profile 80% or more.",
      source: "https://support.google.com/business/answer/3038177",
      workType: "listing",
      effort: "1 hour"
    });
  }
  if (voice && voice.points >= 5) {
    const leader = /** @type {{ name: string, share: number }[]} */ (
      voice.keywords.map((row) => row.topCompetitor).filter(Boolean)
    ).sort((a, b) => b.share - a.share)[0];
    if (leader && leader.share > voice.share) {
      findings.push({
        type: "issue",
        severity: "notice",
        title: `${leader.name} takes more of the map pack around you (${leader.share}% vs your ${voice.share}%)`,
        why: "Share of local voice is how often you are in the top 3 on Google Maps across the area around your business. The local pack gets most of the calls.",
        evidence: voice.keywords
          .map(
            (row) =>
              `"${row.keyword}": you ${row.share}%${row.topCompetitor ? `, ${row.topCompetitor.name} ${row.topCompetitor.share}%` : ""}`
          )
          .join("; "),
        fix: "Close the gaps the local pack findings list (reviews, category, citations), and add a page for each service and nearby area where you drop out.",
        acceptance: "Your share of local voice beats the top competitor's on a rerun.",
        workType: "listing",
        effort: "ongoing"
      });
    }
  }
  const sameCategory = (sameAddress || []).filter((row) => row.sameCategory);
  if (sameAddress?.length) {
    findings.push({
      type: "issue",
      severity: sameCategory.length ? "warning" : "notice",
      title: `${plural(sameAddress.length, "other business", "other businesses")} ${sameAddress.length === 1 ? "is" : "are"} listed at your address`,
      why: "Google filters listings that share an address and category, so only one of them shows in the local pack. Old listings at your address can also pull your calls and reviews.",
      evidence: sameAddress.map((row) => `${row.name}${row.category ? ` (${row.category})` : ""}`).join(", "),
      fix: sameCategory.length
        ? "Add your suite or unit number to the address on your profile, your site and every directory. If one of these is an old or duplicate listing of yours, ask Google to mark it closed or merge it."
        : "Check none of these is an old or duplicate listing of yours. Add your suite or unit number if you share the building.",
      acceptance: "No duplicate or competing listing shares your exact address.",
      source: "https://support.google.com/business/answer/4569145",
      workType: "listing",
      effort: "15 min"
    });
  }
  if (aiAnswers?.prompts?.length && !aiAnswers.prompts.some((row) => row.named)) {
    const rivals = [...new Set(aiAnswers.prompts.flatMap((row) => row.rivalsNamed))];
    findings.push({
      type: "issue",
      severity: "warning",
      title: "AI answers don't name you for local searches",
      why: "People now ask ChatGPT, Perplexity and Gemini for local recommendations. These answers lean on reviews, directories and local press that mention you by name.",
      evidence:
        `${aiAnswers.prompts.map((row) => `${row.engine}: "${row.prompt}"`).join("; ")}. ${rivals.length ? `Named instead: ${rivals.join(", ")}.` : ""}`.trim(),
      fix: "Get listed and reviewed on the directories and local roundups these answers cite, keep your name, address and phone identical everywhere, and state your services and area plainly on your site.",
      acceptance: "A rerun shows your business named in at least one answer.",
      workType: "content",
      effort: "ongoing"
    });
  }
  for (const change of changes || []) {
    findings.push({
      type: "issue",
      severity: ["name", "phone", "website", "address"].includes(change.field) ? "warning" : "notice",
      title: `Your Google profile's ${change.label} changed`,
      why: "Anyone can suggest edits to a Google listing, and Google applies some without asking. A changed name, phone, website or address sends customers and rankings elsewhere.",
      evidence: change.before
        ? `Was "${change.before}", now "${change.after}" (since ${String(depth.previousAt || "").slice(0, 10)}).`
        : `Changed since ${String(depth.previousAt || "").slice(0, 10)}.`,
      fix: "If you didn't make this change, correct it in Google Business Profile today and check the Google updates panel there.",
      acceptance: "The profile shows the details you chose.",
      source: "https://support.google.com/business/answer/7550702",
      workType: "listing",
      effort: "5 min"
    });
  }
  if (googleUpdated?.length) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Google changed your profile and is waiting for you to review it",
      why: "Google applies edits from users and other sources to your listing. Until you accept or reject them, customers may see the changed details.",
      evidence: `Fields with Google updates: ${googleUpdated.join(", ")}.`,
      fix: `Open Google Business Profile, review the Google updates, and keep only what is true for ${host}.`,
      acceptance: "No Google updates are waiting on the profile.",
      source: "https://support.google.com/business/answer/7550702",
      workType: "listing",
      effort: "5 min"
    });
  }
  return findings;
}

const VELOCITY_MIN_DAYS = 14;
const VELOCITY_MAX_DAYS = 120;
/** @param {unknown} value */
const countOf = (value) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null);

/** @param {{ grid?: RankGrid | null, listing?: GoogleLocation | null }} [sources] @returns {ReviewCounts | null} */
export function reviewCounts({ grid = null, listing = null } = {}) {
  const fromGrid = grid?.status === "ready" ? countOf(grid.business?.ratingCount) : null;
  const fromListing = countOf(listing?.reviews?.totalReviewCount);
  const yours = fromGrid ?? (fromListing || null);
  const rivals = (grid?.status === "ready" ? grid.rivals || [] : [])
    .filter((rival) => rival?.name && countOf(rival.ratingCount) !== null)
    .slice(0, 5)
    .map((rival) => ({ name: String(rival?.name), count: countOf(rival?.ratingCount) }));
  if (yours === null && !rivals.length) return null;
  return { yours, rivals };
}

/** @param {ReviewCounts | null} current @param {(DepthHistoryRow | null)[]} [history] */
export function reviewVelocity(current, history = [], now = Date.now()) {
  if (!current) return null;
  const dated = /** @type {(DepthHistoryRow & { checkedAt: string, reviews: Partial<ReviewCounts> })[]} */ (
    history.filter((row) => row?.reviews && Number.isFinite(Date.parse(String(row.checkedAt))))
  );
  const usable = dated
    .map((row) => ({ ...row, age: (now - Date.parse(row.checkedAt)) / DAY_MS }))
    .filter((row) => row.age >= VELOCITY_MIN_DAYS)
    .sort((a, b) => a.age - b.age);
  const base = usable.filter((row) => row.age <= VELOCITY_MAX_DAYS).at(-1) || usable[0];
  if (!base) return null;
  /** @param {number | null} now @param {number | null | undefined} then */
  const perMonth = (now, then) =>
    now === null || then === null || then === undefined
      ? null
      : Math.max(0, Math.round(((now - then) / base.age) * 300) / 10);
  const before = new Map((base.reviews.rivals || []).map((rival) => [normalizeName(rival.name), rival.count]));
  const rivals = /** @type {{ name: string, count: number | null, perMonth: number }[]} */ (
    current.rivals
      .filter((rival) => before.has(normalizeName(rival.name)))
      .map((rival) => ({
        name: rival.name,
        count: rival.count,
        perMonth: perMonth(rival.count, before.get(normalizeName(rival.name)))
      }))
      .filter((rival) => rival.perMonth !== null)
  );
  const yours = perMonth(current.yours, base.reviews.yours ?? null);
  if (yours === null && !rivals.length) return null;
  return {
    since: String(base.checkedAt),
    days: Math.round(base.age),
    yours: { count: current.yours, perMonth: yours },
    rivals: rivals.sort((a, b) => b.perMonth - a.perMonth)
  };
}

/** @param {ReturnType<typeof reviewVelocity>} velocity */
function velocityFindings(velocity) {
  if (!velocity || velocity.yours.perMonth === null || !velocity.rivals.length) return [];
  const fastest = velocity.rivals[0];
  const mine = velocity.yours.perMonth;
  if (fastest.perMonth < 1 || fastest.perMonth < mine * 1.5 || fastest.perMonth - mine < 1) return [];
  const faster = velocity.rivals.filter((rival) => rival.perMonth > mine && rival.perMonth >= 1);
  return [
    {
      type: "issue",
      severity: "warning",
      title: `${faster.length === 1 ? "A rival is" : `${faster.length} rivals are`} gaining Google reviews faster than you`,
      why: "How often new reviews arrive matters as much as the total: a steady flow keeps your rating current and signals an active business, and a rival who out-collects you will pass your count even if you lead today.",
      evidence: `Over the last ${velocity.days} ${forCount(velocity.days, "day", "days")} you gained about ${mine} ${forCount(mine, "review", "reviews")} a month. ${faster
        .slice(0, 3)
        .map((rival) => `${rival.name}: about ${rival.perMonth} a month (${rival.count} in total)`)
        .join("; ")}.`,
      fix: `Ask every customer for a review right after the job, with a direct review link in your receipt, follow-up email or text. Aim for at least ${Math.ceil(fastest.perMonth)} new ${forCount(Math.ceil(fastest.perMonth), "review", "reviews")} a month, reply to each one, and never offer anything in return.`,
      acceptance: `Your new reviews per month match or beat ${fastest.name}'s on the next checks.`,
      source: "https://support.google.com/business/answer/3474122",
      workType: "listing",
      effort: "ongoing"
    }
  ];
}

/** @param {{ grid?: RankGrid | null, listing?: DepthListing | null, googleUpdated?: string[], previous?: { checkedAt?: string, profile?: ProfileSnapshot | null, grid?: GridSnapshot | null } | null, history?: (DepthHistoryRow | null)[], aiAnswers?: AiAnswers | null, statuses?: (ListingStatusRow | null)[] | null, host?: string, now?: number }} [inputs] */
export function buildLocalDepth({
  grid = null,
  listing = null,
  googleUpdated = [],
  previous = null,
  history = [],
  aiAnswers = null,
  statuses = [],
  host = "",
  now = Date.now()
} = {}) {
  const gridReady = grid?.status === "ready";
  const askMaps = askMapsReadiness(listing, now);
  const voice = gridReady ? shareOfLocalVoice(grid) : null;
  const snapshot = profileSnapshot({ listing, business: gridReady ? grid.business : null });
  const changes = profileChanges(snapshot, previous?.profile);
  const compare = gridReady ? compareGridRuns(gridSnapshot(grid), previous?.grid) : null;
  const sameAddress = gridReady ? grid.sameAddress || [] : [];
  const reviewTrend = reviewVelocity(reviewCounts({ grid, listing }), history, now);
  const performance = listing?.performance || null;
  const profileStatuses = /** @type {ListingStatusRow[]} */ (
    (statuses || []).filter((row) => row?.state && row.state !== "unknown")
  );
  const ready =
    profileStatuses.length ||
    askMaps ||
    voice ||
    changes.length ||
    googleUpdated.length ||
    aiAnswers?.prompts?.length ||
    reviewTrend ||
    performance;
  if (!ready) return null;
  const depth = {
    status: "ready",
    askMaps,
    voice,
    compare,
    sameAddress,
    aiAnswers: aiAnswers?.prompts?.length ? aiAnswers : null,
    changes,
    googleUpdated,
    reviewTrend,
    performance,
    statuses: profileStatuses,
    previousAt: previous?.checkedAt || "",
    findings: /** @type {AuditFinding[]} */ ([])
  };
  depth.findings = [
    ...listingStatusFindings(profileStatuses),
    ...depthFindings(depth, host),
    ...velocityFindings(reviewTrend),
    ...performanceFindings(performance, listing?.title || "Your listing"),
    ...profileActionFindings(profileActions(listing), { siteHost: host, title: listing?.title || "Your listing" })
  ];
  return depth;
}

/** @param {ReturnType<typeof buildLocalDepth> | undefined} depth */
export function localDepthTeaser(depth) {
  if (depth?.status !== "ready") return null;
  return {
    status: "locked",
    share: depth.voice?.share ?? null,
    askMapsScore: depth.askMaps?.score ?? null,
    changes: depth.changes.length + (depth.googleUpdated.length ? 1 : 0),
    profileProblems: (depth.statuses || []).filter((row) => isListingProblem(row.state)).length
  };
}

/** @param {SchemaNode[]} [nodes] @returns {LocalBusinessSchema | null} */
export function localBusinessSchema(nodes = []) {
  const local = nodes.filter((item) => item.types.some(isLocalBusinessType));
  if (!local.length) return null;
  const own = local.filter((item) => !item.aside);
  const units = own.length ? [] : local.filter((item) => !item.listed && UNIT_KEYS.has(String(item.aside)));
  const organization = nodes.filter(
    (item) =>
      !item.aside && !item.listed && item.types.some((type) => type === "organization" || type === "corporation")
  );
  /** @param {unknown} value */
  const names = (value) =>
    (Array.isArray(value) ? value : value ? [value] : [])
      .map((item) => (typeof item === "string" ? item : item?.name || item?.address?.addressLocality || ""))
      .map((item) => String(item).trim())
      .filter(Boolean);
  return {
    streetAddress: local.some((item) => {
      const address = /** @type {string | SchemaValue | undefined} */ (item.node.address);
      return Boolean(typeof address === "string" ? /\d/.test(address) : address?.streetAddress);
    }),
    areaServed: [...new Set(local.flatMap((item) => names(item.node.areaServed || item.node.serviceArea)))].slice(
      0,
      30
    ),
    ...schemaNap(own),
    nodes: [...own]
      .sort(
        (a, b) =>
          Number(HQ_NAME.test(String(b.node.name || ""))) - Number(HQ_NAME.test(String(a.node.name || ""))) ||
          String(a.node.name || "").length - String(b.node.name || "").length
      )
      .slice(0, 10)
      .map((item) => {
        const { names = [], ...nap } = schemaNap([item]);
        const locality = String(listOf(item.node.address)[0]?.addressLocality || "")
          .trim()
          .slice(0, 60);
        return { name: names[0] || "", ...(locality ? { locality } : {}), ...nap };
      }),
    ...(own.length || units.length
      ? {}
      : {
          partnersOnly: true,
          listed: local
            .filter((item) => item.aside === "itemListElement")
            .slice(0, 10)
            .map((item) => ({
              name: String(item.node.name || "")
                .trim()
                .slice(0, 120),
              url: typeof item.node.url === "string" ? item.node.url.trim().slice(0, 300) : "",
              locality: String(listOf(item.node.address)[0]?.addressLocality || "")
                .trim()
                .slice(0, 60),
              ...schemaNap([item])
            }))
        }),
    ...(units.length ? { units: units.slice(0, 6).map((item) => ({ key: item.aside, ...schemaNap([item]) })) } : {}),
    ...(units.length && organization.length ? { organization: schemaNap(organization) } : {})
  };
}

const UNIT_KEYS = new Set(["subOrganization", "department"]);

/** @param {unknown} value @returns {SchemaValue[]} JSON-LD values are read with optional field reads, and a string or number value reads every field as undefined */
const listOf = (value) => (Array.isArray(value) ? value : value ? [value] : []);

/** @param {SchemaNode[]} local @returns {SchemaNap} */
function schemaNap(local) {
  const telephones = [
    ...new Set(local.flatMap((item) => listOf(item.node.telephone)).map((value) => String(value).trim().slice(0, 40)))
  ]
    .filter(Boolean)
    .slice(0, 3);
  /** @type {SchemaAddress[]} */
  const addresses = [];
  for (const entry of local.flatMap((item) => listOf(item.node.address))) {
    const value = /** @type {string | SchemaValue} */ (entry);
    const row =
      typeof value === "string"
        ? { streetAddress: value.trim().slice(0, 200), postalCode: "" }
        : {
            streetAddress: String(value?.streetAddress || "")
              .trim()
              .slice(0, 200),
            postalCode: String(value?.postalCode || "")
              .trim()
              .slice(0, 20)
          };
    if (
      (row.streetAddress || row.postalCode) &&
      !addresses.some((seen) => JSON.stringify(seen) === JSON.stringify(row))
    )
      addresses.push(row);
  }
  const names = [
    ...new Set(
      local.map((item) =>
        String(item.node.name || "")
          .trim()
          .slice(0, 120)
      )
    )
  ]
    .filter(Boolean)
    .slice(0, 3);
  return {
    ...(telephones.length ? { telephones } : {}),
    ...(addresses.length ? { addresses: addresses.slice(0, 3) } : {}),
    ...(names.length ? { names } : {})
  };
}

/** @param {{ listing?: DepthListing | null, pages?: AuditPage[] }} [inputs] */
export function serviceAreaFindings({ listing = null, pages = [] } = {}) {
  const places = (listing?.serviceArea?.places?.placeInfos || [])
    .map((place) => String(place?.placeName || "").trim())
    .filter(Boolean);
  if (!listing || (!places.length && !listing.serviceArea?.businessType)) return [];
  const name = listing.title || "Your listing";
  const showsAddress = Boolean((listing.storefrontAddress?.addressLines || []).filter(Boolean).length);
  const visitsOnly = listing.serviceArea?.businessType === "CUSTOMER_LOCATION_ONLY";
  const schema =
    /** @type {(LocalBusinessSchema & { areaServed: string[] })[]} localBusinessSchema always sets areaServed */ (
      pages.map((page) => page.localSchema).filter(Boolean)
    );
  const findings = [];
  if (visitsOnly && showsAddress) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Your service-area listing shows a street address",
      why: "Google's rules say a business that serves customers at their location, and doesn't take visitors, must hide its address. Listings that break this get suspended.",
      evidence: `${name} is set to serve customers at their location but shows ${listing.storefrontAddress?.addressLines?.join(", ")}.`,
      fix: "In Google Business Profile, open Business information, Location, and clear the business address. Keep the service areas.",
      acceptance: "The profile lists service areas and no street address.",
      source: "https://support.google.com/business/answer/9157481",
      workType: "listing",
      effort: "5 min"
    });
  }
  if (places.length > 20) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: `Your profile lists ${places.length} service ${forCount(places.length, "area", "areas")}`,
      why: "Google allows up to 20 service areas and says they should not reach more than about two hours' drive from your base.",
      evidence: `${name}: ${places.slice(0, 25).join(", ")}.`,
      fix: "Keep the 20 cities or postcodes you most want work from, and cover the rest on your site.",
      acceptance: "The profile lists 20 or fewer service areas.",
      source: "https://support.google.com/business/answer/9157481",
      workType: "listing",
      effort: "10 min"
    });
  }
  if (!showsAddress && schema.some((item) => item.streetAddress)) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Your site's LocalBusiness markup shows the address your Google profile hides",
      why: "When the profile hides your address, publishing it in structured data tells Google and AI answers a location that customers can't visit, and the two sources disagree.",
      evidence: `${name} hides its address, but the LocalBusiness JSON-LD on your site has a streetAddress.`,
      fix: "In the JSON-LD, drop streetAddress (keep locality, region and postcode if you like) and list your service areas in areaServed.",
      acceptance: "The markup has areaServed and no street address.",
      source: "https://developers.google.com/search/docs/appearance/structured-data/local-business",
      workType: "technical",
      effort: "15 min"
    });
  }
  if (places.length && !schema.some((item) => item.areaServed.length)) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Your site's markup doesn't list the areas you serve",
      why: "areaServed in LocalBusiness markup tells search engines and AI answers where you work, matching the service areas on your profile.",
      evidence: `${name} serves ${places.slice(0, 6).join(", ")}${places.length > 6 ? " and more" : ""}; no LocalBusiness markup on the pages checked lists areaServed.`,
      fix: `Add "areaServed": [${places
        .slice(0, 4)
        .map((place) => `"${place}"`)
        .join(", ")}${places.length > 4 ? ", …" : ""}] to your LocalBusiness JSON-LD.`,
      acceptance: "The LocalBusiness markup lists your service areas in areaServed.",
      source: "https://schema.org/areaServed",
      workType: "technical",
      effort: "15 min"
    });
  }
  const text = pages.map((page) => (page.rendered?.bodyText || page.static?.bodyText || "").toLowerCase()).join(" ");
  const missing = places.filter((place) => {
    const town = place.split(",")[0].trim().toLowerCase();
    return town.length > 2 && !text.includes(town);
  });
  if (places.length && missing.length) {
    findings.push({
      type: "issue",
      severity: "notice",
      title: `${missing.length} of your ${places.length} service ${forCount(places.length, "area", "areas")} ${forCount(missing.length, "isn't", "aren't")} mentioned on your site`,
      why: "Google and AI answers match a service-area business to a town partly from the site. Areas you never mention rank worst in the local pack.",
      evidence: `Not found in the pages crawled: ${missing.slice(0, 10).join(", ")}.`,
      fix: "Say which towns you cover on your service pages, and add a page for each main area with real local detail: jobs done there, travel times and reviews from customers there.",
      acceptance: "Each service area is named on at least one page.",
      workType: "content",
      effort: missing.length > 5 ? "half a day" : "1 hour"
    });
  }
  return findings;
}
