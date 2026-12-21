import { isListingProblem, listingStatusFindings } from "./gbp-status.js";
import { profileActionChecks, profileActionFindings, profileActions } from "./profile-actions.js";
import { performanceFindings } from "./gbp-performance.js";
import { normalizeName, ownTopSpot, sameBusiness } from "./local-rank-grid.js";
import { isLocalBusinessType } from "./local-business-types.js";

const HQ_NAME = /\b(head\s*office|headquarters|head quarters|hq|main office|registered office)\b/i;

const DAY_MS = 86_400_000;
const STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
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
const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;
const pct = (part, whole) => (whole ? Math.round((part / whole) * 100) : 0);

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

export function sameAddressBusinesses(places = [], business = {}) {
  const key = streetKey(business.address);
  if (!key) return [];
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

export function shareOfLocalVoice(grid) {
  if (grid?.status !== "ready") return null;
  const keywords = grid.keywords.map((row) => {
    const known = row.cells.filter((cell) => cell.rank !== null);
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

export function gridSnapshot(grid) {
  if (grid?.status !== "ready") return null;
  return {
    checkedAt: grid.checkedAt,
    keywords: grid.keywords.map((row) => ({
      keyword: row.keyword,
      top3: row.summary.top3,
      points: row.summary.points,
      averageRank: row.summary.averageRank,
      ranks: row.cells.map((cell) => [cell.row, cell.col, cell.rank])
    }))
  };
}

export function localSnapshotRows({ site = "", checkedAt = "", profile = null, grid = null } = {}) {
  const base = {
    checked_at: String(checkedAt),
    site: String(site || "").replace(/^www\./, ""),
    reviews: Number.isFinite(profile?.reviews?.yours) ? profile.reviews.yours : null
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

const PROFILE_FIELDS = [
  ["name", "name"],
  ["phone", "phone"],
  ["website", "website"],
  ["address", "address"],
  ["category", "primary category"],
  ["hours", "opening hours"]
];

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

const comparable = (field, value) =>
  field === "phone"
    ? String(value || "").replace(/\D/g, "")
    : field === "website"
      ? String(value || "")
          .toLowerCase()
          .replace(/^https?:\/\/(www\.)?/, "")
          .replace(/\/$/, "")
      : normalizeName(value);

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
        ? `${description.length} characters; Ask Maps quotes it, so say what you do, for whom and where in 250 to 750.`
        : "No description."
    },
    {
      key: "categories",
      label: "Extra categories",
      ok: (listing.categories?.additionalCategories || []).length > 0,
      detail: `${plural((listing.categories?.additionalCategories || []).length, "additional category")}.`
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
          : `${plural(media.count, "photo")}${media.latest ? `, newest ${daysSince(media.latest)} days old` : ""}.`
    },
    {
      key: "updates",
      label: "Updates posted",
      ok: posts === null ? null : daysSince(posts.latest) <= 30,
      detail:
        posts === null
          ? "Not readable."
          : posts.latest
            ? `Last Update ${daysSince(posts.latest)} days ago.`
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
const NEAR = (part) =>
  String.raw`${ASKED}[^.!?]{0,120}${TELL}[^.!?]{0,60}${part}|${TELL}[^.!?]{0,60}${part}[^.!?]{0,120}${ASKED}`;
export const DIRECTION = [
  new RegExp(NEAR(STAFF), "i"),
  new RegExp(NEAR(TOPIC), "i"),
  /\b(?:[Mm]ention(?:s|ing)?|[Nn]ame|[Ss]hout[- ]?out to)\s+(?!(?:Google|Facebook|Yelp|Trustpilot|Tripadvisor|Us|It|Them|This|That|Your|Our|The|What|How|Why|Anything|Everything)\b)[A-Z][a-z]{1,20}\b[^.!?]{0,80}\b(?:your|a)(?: \w+)? review\b|\b(?:[Yy]our|[Aa])(?: \w+)? review\b[^.!?]{0,80}\b(?:[Mm]ention(?:s|ing)?|[Nn]ame|[Ss]hout[- ]?out to)\s+(?!(?:Google|Facebook|Yelp|Trustpilot|Tripadvisor|Us|It|Them|This|That|Your|Our|The|What|How|Why|Anything|Everything)\b)[A-Z][a-z]{1,20}\b/
];

function quote(text, pattern) {
  const match = pattern.exec(text);
  if (!match) return "";
  const start = Math.max(0, match.index - 20);
  return text
    .slice(start, match.index + match[0].length + 20)
    .replace(/\s+/g, " ")
    .trim();
}

export function reviewGatingFindings(pages = []) {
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

export function unansweredReviews(reviews = [], limit = 10) {
  return reviews
    .filter((review) => !review.replied && review.id)
    .sort((a, b) => (STARS[a.starRating] || 5) - (STARS[b.starRating] || 5))
    .slice(0, limit);
}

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
    const leader = voice.keywords
      .map((row) => row.topCompetitor)
      .filter(Boolean)
      .sort((a, b) => b.share - a.share)[0];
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
      title: `${plural(sameAddress.length, "other business")} ${sameAddress.length === 1 ? "is" : "are"} listed at your address`,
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
const countOf = (value) => (Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null);

export function reviewCounts({ grid = null, listing = null } = {}) {
  const fromGrid = grid?.status === "ready" ? countOf(grid.business?.ratingCount) : null;
  const fromListing = countOf(listing?.reviews?.totalReviewCount);
  const yours = fromGrid ?? (fromListing || null);
  const rivals = (grid?.status === "ready" ? grid.rivals || [] : [])
    .filter((rival) => rival?.name && countOf(rival.ratingCount) !== null)
    .slice(0, 5)
    .map((rival) => ({ name: String(rival.name), count: countOf(rival.ratingCount) }));
  if (yours === null && !rivals.length) return null;
  return { yours, rivals };
}

export function reviewVelocity(current, history = [], now = Date.now()) {
  if (!current) return null;
  const usable = history
    .filter((row) => row?.reviews && Number.isFinite(Date.parse(row.checkedAt)))
    .map((row) => ({ ...row, age: (now - Date.parse(row.checkedAt)) / DAY_MS }))
    .filter((row) => row.age >= VELOCITY_MIN_DAYS)
    .sort((a, b) => a.age - b.age);
  const base = usable.filter((row) => row.age <= VELOCITY_MAX_DAYS).at(-1) || usable[0];
  if (!base) return null;
  const perMonth = (now, then) =>
    now === null || then === null || then === undefined
      ? null
      : Math.max(0, Math.round(((now - then) / base.age) * 300) / 10);
  const before = new Map((base.reviews.rivals || []).map((rival) => [normalizeName(rival.name), rival.count]));
  const rivals = current.rivals
    .filter((rival) => before.has(normalizeName(rival.name)))
    .map((rival) => ({
      name: rival.name,
      count: rival.count,
      perMonth: perMonth(rival.count, before.get(normalizeName(rival.name)))
    }))
    .filter((rival) => rival.perMonth !== null);
  const yours = perMonth(current.yours, base.reviews.yours ?? null);
  if (yours === null && !rivals.length) return null;
  return {
    since: String(base.checkedAt),
    days: Math.round(base.age),
    yours: { count: current.yours, perMonth: yours },
    rivals: rivals.sort((a, b) => b.perMonth - a.perMonth)
  };
}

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
      evidence: `Over the last ${velocity.days} days you gained about ${mine} reviews a month. ${faster
        .slice(0, 3)
        .map((rival) => `${rival.name}: about ${rival.perMonth} a month (${rival.count} in total)`)
        .join("; ")}.`,
      fix: `Ask every customer for a review right after the job, with a direct review link in your receipt, follow-up email or text. Aim for at least ${Math.ceil(fastest.perMonth)} new reviews a month, reply to each one, and never offer anything in return.`,
      acceptance: `Your new reviews per month match or beat ${fastest.name}'s on the next checks.`,
      source: "https://support.google.com/business/answer/3474122",
      workType: "listing",
      effort: "ongoing"
    }
  ];
}

export function buildLocalDepth({
  grid = null,
  listing = null,
  googleUpdated = [],
  previous = null,
  history = [],
  aiAnswers = null,
  statuses = [],
  host = "",
  now = Date.now(),
  pages = [],
  locations = [],
  localSeo = {},
  questions = []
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
  const profileStatuses = (statuses || []).filter((row) => row?.state && row.state !== "unknown");
  const servicePages = servicePageGap({ listing, locations, localSeo, pages, questions });
  const servicePagesReady = Boolean(servicePages.services.length || servicePages.areas.length);
  const ready =
    profileStatuses.length ||
    askMaps ||
    voice ||
    changes.length ||
    googleUpdated.length ||
    aiAnswers?.prompts?.length ||
    reviewTrend ||
    performance ||
    servicePagesReady;
  if (!ready) return null;
  const { findings: servicePageFindings, ...servicePagesData } = servicePages;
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
    servicePages: servicePagesReady ? servicePagesData : null,
    statuses: profileStatuses,
    previousAt: previous?.checkedAt || ""
  };
  depth.findings = [
    ...listingStatusFindings(profileStatuses),
    ...depthFindings(depth, host),
    ...velocityFindings(reviewTrend),
    ...performanceFindings(performance, listing?.title || "Your listing"),
    ...profileActionFindings(profileActions(listing), { siteHost: host, title: listing?.title || "Your listing" }),
    ...(servicePagesReady ? servicePageFindings : [])
  ];
  return depth;
}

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

export function localBusinessSchema(nodes = []) {
  const local = nodes.filter((item) => item.types.some(isLocalBusinessType));
  if (!local.length) return null;
  const own = local.filter((item) => !item.aside);
  const units = own.length ? [] : local.filter((item) => !item.listed && UNIT_KEYS.has(item.aside));
  const organization = nodes.filter(
    (item) =>
      !item.aside && !item.listed && item.types.some((type) => type === "organization" || type === "corporation")
  );
  const names = (value) =>
    (Array.isArray(value) ? value : value ? [value] : [])
      .map((item) => (typeof item === "string" ? item : item?.name || item?.address?.addressLocality || ""))
      .map((item) => String(item).trim())
      .filter(Boolean);
  return {
    streetAddress: local.some((item) => {
      const address = item.node.address;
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

const listOf = (value) => (Array.isArray(value) ? value : value ? [value] : []);

function schemaNap(local) {
  const telephones = [
    ...new Set(local.flatMap((item) => listOf(item.node.telephone)).map((value) => String(value).trim().slice(0, 40)))
  ]
    .filter(Boolean)
    .slice(0, 3);
  const addresses = [];
  for (const value of local.flatMap((item) => listOf(item.node.address))) {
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

export function serviceAreaFindings({ listing = null, pages = [] } = {}) {
  const places = (listing?.serviceArea?.places?.placeInfos || [])
    .map((place) => String(place?.placeName || "").trim())
    .filter(Boolean);
  if (!listing || (!places.length && !listing.serviceArea?.businessType)) return [];
  const name = listing.title || "Your listing";
  const showsAddress = Boolean((listing.storefrontAddress?.addressLines || []).filter(Boolean).length);
  const visitsOnly = listing.serviceArea?.businessType === "CUSTOMER_LOCATION_ONLY";
  const schema = pages.map((page) => page.localSchema).filter(Boolean);
  const findings = [];
  if (visitsOnly && showsAddress) {
    findings.push({
      type: "issue",
      severity: "warning",
      title: "Your service-area listing shows a street address",
      why: "Google's rules say a business that serves customers at their location, and doesn't take visitors, must hide its address. Listings that break this get suspended.",
      evidence: `${name} is set to serve customers at their location but shows ${listing.storefrontAddress.addressLines.join(", ")}.`,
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
      title: `Your profile lists ${places.length} service areas`,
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
      title: `${missing.length} of your ${places.length} service areas aren't mentioned on your site`,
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

const SERVICE_PAGE_MAX_PAIRS = 10;
const DOORWAY_POLICY = "https://developers.google.com/search/docs/essentials/spam-policies";
const MATCH_STOPWORDS = new Set(
  "a an and are as at be by can do does for from how i in is it its me my of on or our should the their them there these this to was we what when where which who why will with you your versus vs".split(
    " "
  )
);

const cleanLabel = (value, max = 120) =>
  String(value || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);

const wordsOf = (value) =>
  cleanLabel(value, 240)
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/\+/g, " and ")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => (word.length > 4 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word));

function matchTokens(value) {
  const all = [...new Set(wordsOf(value))];
  const meaningful = all.filter((word) => !MATCH_STOPWORDS.has(word));
  return meaningful.length ? meaningful : all;
}

const uniqueLabels = (values, max = 120) => {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const label = cleanLabel(value, max);
    const key = label.toLowerCase();
    if (!label || seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
};

const serviceName = (value) => {
  if (!value) return "";
  if (typeof value === "string") return cleanLabel(value);
  const direct =
    value.displayName ||
    value.label?.displayName ||
    value.serviceType?.displayName ||
    value.title ||
    (value.name && !/^(categories|gcid|job_type_id)[:/]/i.test(String(value.name)) ? value.name : "");
  if (direct) return cleanLabel(direct);
  const id = value.serviceTypeId || value.id || value.name;
  if (!id) return "";
  return cleanLabel(String(id).split(/[:/]/).pop().replace(/[_-]+/g, " "));
};

function listingServices(listing = {}) {
  const names = [];
  const categories = listing.categories || {};
  names.push(serviceName(categories.primaryCategory));
  const additional = Array.isArray(categories.additionalCategories)
    ? categories.additionalCategories
    : categories.additionalCategories
      ? [categories.additionalCategories]
      : [];
  for (const category of additional) names.push(serviceName(category));
  for (const item of Array.isArray(listing.serviceItems) ? listing.serviceItems : []) {
    if (!item) continue;
    if (item.freeFormServiceItem) {
      const free = item.freeFormServiceItem;
      names.push(serviceName(free.label || free));
    } else if (item.structuredServiceItem) {
      const structured = item.structuredServiceItem;
      names.push(serviceName(structured.displayName || structured.serviceTypeId || structured));
    } else {
      names.push(serviceName(item));
    }
  }
  return names;
}

function listingAreaNames(listing = {}) {
  const infos = listing?.serviceArea?.places?.placeInfos || [];
  return infos.map((place) => cleanLabel(String(place?.placeName || place?.name || "").split(",")[0], 80));
}

function townFromAddress(address = "") {
  const parts = String(address || "")
    .split(",")
    .map((part) => part.replace(/\d+/g, "").trim())
    .filter(Boolean);
  if (parts.length >= 3) {
    return (
      parts
        .at(-2)
        .replace(/\b[A-Z]{2}\b/g, "")
        .trim() ||
      parts.at(-3) ||
      ""
    );
  }
  return parts.length === 2 ? parts[1].replace(/\b[A-Z]{2}\b/g, "").trim() : "";
}

function listingTown(location = {}) {
  const address = location?.storefrontAddress || location?.address || {};
  const locality = typeof address === "string" ? "" : cleanLabel(address.locality || location?.locality || "", 80);
  if (locality) return locality;
  if (typeof address === "string") return cleanLabel(townFromAddress(address) || "", 80);
  const joined = [...(address.addressLines || []), address.locality, address.administrativeArea, address.postalCode]
    .filter(Boolean)
    .join(", ");
  return cleanLabel(townFromAddress(joined) || "", 80);
}

function localKeywordsList(localSeo = {}) {
  const raw = localSeo.services || localSeo.localKeywords || localSeo.local_keywords || [];
  const list = Array.isArray(raw) ? raw : String(raw || "").split(/[\n,]+/);
  return list.map((item) => serviceName(item));
}

const pageTitle = (page = {}) =>
  cleanLabel(
    [page.rendered?.title, page.static?.title, page.title, page.meta?.title].find(
      (value) => typeof value === "string" && value.trim()
    ) || "",
    240
  );

function pageH1s(page = {}) {
  const list = [];
  const push = (value) => {
    if (Array.isArray(value)) list.push(...value);
    else if (value) list.push(value);
  };
  push(page.rendered?.h1s);
  push(page.static?.h1s);
  push(page.h1s);
  push(page.rendered?.h1);
  push(page.h1);
  for (const heading of page.rendered?.headings || page.headings || []) {
    if (typeof heading === "string") {
      push(heading);
    } else if (
      heading &&
      (heading.level === 1 || /^h1$/i.test(String(heading.level || heading.tag || heading.type || "")))
    ) {
      push(heading.text || heading.heading || heading.value || "");
    }
  }
  return list
    .map((value) => (typeof value === "string" ? cleanLabel(value, 240) : cleanLabel(value?.text || "", 240)))
    .filter(Boolean);
}

function pageUrlPath(page = {}) {
  const raw = page.url || page.finalUrl || page.rendered?.finalUrl || page.static?.finalUrl || "";
  try {
    return decodeURIComponent(new URL(String(raw), "https://local.test").pathname);
  } catch {
    return String(raw);
  }
}

const pageMentions = (pageTokens, wanted) => Boolean(wanted.length) && wanted.every((token) => pageTokens.has(token));

function pageTokensFor(page) {
  const h1s = pageH1s(page).join(" ");
  return new Set([...matchTokens(pageTitle(page)), ...matchTokens(h1s), ...matchTokens(pageUrlPath(page))]);
}

const questionText = (value) => {
  if (!value) return "";
  if (typeof value === "string") return cleanLabel(value, 200);
  return cleanLabel(value.heading || value.query || value.question || value.text || value.prompt || "", 200);
};

function cleanQuestions(questions = []) {
  const list = Array.isArray(questions) ? questions : [];
  return uniqueLabels(list.map(questionText), 200);
}

function pickQuestions(questions, targets = []) {
  const scored = questions.map((question, index) => {
    const asked = new Set(wordsOf(question));
    let score = 0;
    for (const target of targets) {
      if (matchTokens(target.service || "").some((token) => asked.has(token))) score += 2;
      if (matchTokens(target.area || "").some((token) => asked.has(token))) score += 1;
    }
    return { question, score, index };
  });
  const relevant = scored
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, 3)
    .map((row) => row.question);
  return relevant.length ? relevant : questions.slice(0, 2);
}

const questionSentence = (questions) =>
  questions.length
    ? ` Answer the buyer questions already in this report, such as ${questions.map((q) => `"${q}"`).join(", ")}, in a short section under the page intro.`
    : "";

export function servicePageGap({ listing = null, locations = [], localSeo = {}, pages = [], questions = [] } = {}) {
  const seo = /** @type {Record<string, any>} */ (localSeo || {});
  const allLocations = (locations || []).filter(Boolean);
  const profileListings = [listing, ...allLocations].filter(Boolean);
  const hasProfile = profileListings.length > 0;
  const profileServices = profileListings.flatMap(listingServices);
  const services = uniqueLabels(profileServices.length ? profileServices : localKeywordsList(seo));
  let areaValues = [];
  if (allLocations.length > 1) {
    areaValues = allLocations.map(listingTown);
    if (!areaValues.some(Boolean)) areaValues = profileListings.flatMap(listingAreaNames);
  } else {
    const primary = listing || allLocations[0] || null;
    if (primary) {
      areaValues = listingAreaNames(primary);
      if (!areaValues.some(Boolean)) areaValues = [listingTown(primary)];
    }
  }
  if (!hasProfile) {
    areaValues = [seo.town || seo.city || seo.locality || "", townFromAddress(seo.address || "")];
  }
  const areas = uniqueLabels(areaValues, 80);
  const pageList = Array.isArray(pages) ? pages : [];
  const pageTokens = pageList.map(pageTokensFor);
  const serviceTokens = new Map(services.map((service) => [service, matchTokens(service)]));
  const areaTokens = new Map(areas.map((area) => [area, matchTokens(area)]));
  const missingServices = services.filter(
    (service) => !pageTokens.some((tokens) => pageMentions(tokens, serviceTokens.get(service)))
  );
  const allMissingServiceAreas = [];
  for (const service of services) {
    for (const area of areas) {
      const named = pageTokens.some(
        (tokens) => pageMentions(tokens, serviceTokens.get(service)) && pageMentions(tokens, areaTokens.get(area))
      );
      if (!named) allMissingServiceAreas.push({ service, area });
    }
  }
  const missingServiceAreas = allMissingServiceAreas.slice(0, SERVICE_PAGE_MAX_PAIRS);
  const missingPairCount = allMissingServiceAreas.length;
  const missingPairs = missingServiceAreas.map((pair) => ({
    ...pair,
    key: `${pair.service} in ${pair.area}`
  }));
  const ideaList = cleanQuestions(questions);
  const findings = [];
  if (missingServices.length) {
    const picked = pickQuestions(
      ideaList,
      missingServices.map((service) => ({ service, area: areas[0] || "" }))
    );
    const names = missingServices.join(", ");
    findings.push({
      type: "issue",
      severity: "warning",
      title: `Missing service pages: ${names}`,
      why: "A service with no dedicated page gives people and search engines nothing to rank for that service. A page only counts as being about a service when the service is named in its title, H1 or URL.",
      evidence: `Services with no page: ${names}. Checked ${pageList.length} crawled page${pageList.length === 1 ? "" : "s"} by title, H1 and URL.`,
      fix: `Create one page per service per main area, only where you can add real local detail, instead of one generic page per town. Put the service and town in the page title, H1 and first line, starting with ${missingServices[0]}${areas[0] ? ` in ${areas[0]}` : ""}.${questionSentence(picked)} Add proof from that area only: jobs done there, travel times or reviews from customers there. End with one clear next step such as Get a quote. Google's doorway-page spam policy flags many near-identical city pages, so skip any area where you cannot add real local detail. Next step: draft the ${missingServices[0]} page first.`,
      acceptance: `Every service has a page that names it in the title, H1 or URL, and each service-and-area page carries real local proof.`,
      source: DOORWAY_POLICY,
      workType: "content",
      effort: missingServices.length > 3 ? "1 day" : "1 hour",
      services: missingServices
    });
  }
  if (missingPairCount) {
    const picked = pickQuestions(ideaList, missingServiceAreas.slice(0, 5));
    const labels = missingPairs.map((pair) => pair.key);
    const evidenceLabels = labels;
    const example = missingServiceAreas[0];
    findings.push({
      type: "issue",
      severity: "warning",
      title: `Missing service and area pages: ${evidenceLabels.join(", ")}`,
      why: "People searching for a service in a town need a page that names both. Google's doorway-page spam policy treats many near-identical pages aimed at different towns as abuse, so only build pages where you have real local proof, not town-swapped copies.",
      evidence: `Missing service/area pages (${missingPairCount}): ${evidenceLabels.join(", ")}${missingPairCount > SERVICE_PAGE_MAX_PAIRS ? ", …" : ""}. Checked title, H1 and URL on ${pageList.length} crawled page${pageList.length === 1 ? "" : "s"}.`,
      fix: `Publish one page per service per main area for these missing pairs: ${labels.join(", ")}${missingPairCount > SERVICE_PAGE_MAX_PAIRS ? ` and ${missingPairCount - SERVICE_PAGE_MAX_PAIRS} more` : ""}. Put the service and town in the page title, H1 and first line, such as "${example.service} in ${example.area}".${questionSentence(picked)} Add proof from that area only: jobs done there, travel times or a review from a customer there. End each page with one clear next step such as Get a quote. Because Google's doorway-page policy flags many near-identical city pages, skip any area where you cannot add real local detail and link to the main service page instead. Next step: draft the ${example.service} in ${example.area} page first.`,
      acceptance: `Each missing pair has one page naming both service and town, with real local proof and one clear next step; no near-identical town pages.`,
      source: DOORWAY_POLICY,
      workType: "content",
      effort: missingPairCount > 4 ? "1 day" : "half a day",
      pairs: missingPairs
    });
  }
  return {
    status: "ready",
    services,
    areas,
    missingServices,
    missingServiceAreas,
    missingPairCount,
    missingPairs,
    findings
  };
}
