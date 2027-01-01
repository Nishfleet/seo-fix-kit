import { stripRawTextBlocks } from "./html.js";
import { gridSetting } from "./local-rank-grid.js";
import { fetchPublicUrl, isPrivateHost, normalizeHttpUrl } from "./url-safety.js";
import { cleanText, splitDelimitedLine } from "./text.js";
import { isLocalBusinessType } from "./local-business-types.js";
import { forCount } from "./for-count.js";

const MAX_CITATION_ROWS = 30;
const MAX_LOCAL_KEYWORDS = 30;
const FETCH_TIMEOUT_MS = 7000;
const MAX_CITATION_TEXT_BYTES = 250_000;

/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {import("./audit/types").AuditFetcher} AuditFetcher */
/** @typedef {import("./audit/types").PrivateDnsGuard} PrivateDnsGuard */
/** @typedef {import("./audit/types").SchemaAddress} SchemaAddress */
/** @typedef {import("./audit/types").SchemaNap} SchemaNap */
/** @typedef {import("./audit/types").SchemaNapEntry} SchemaNapEntry */
/** @typedef {import("./audit/types").LocalBusinessSchema} LocalBusinessSchema */
/** @typedef {{ id: string, sourceUrl: string, expectedName: string, expectedPhone: string, expectedAddress: string }} CitationRow */
/** @typedef {{ businessName: string, phone: string, address: string, googleBusinessProfileUrl: string, localKeywords: string[], citationRows: CitationRow[], gridSize?: number, gridSpacingKm?: number, enabled?: boolean }} LocalSeoFields */
/** @typedef {{ url?: string, pages?: AuditPage[] }} LocalSeoReport */
/** @typedef {SchemaNapEntry & { unit?: boolean, list?: boolean, besideHead: boolean, franchise: boolean }} NapEntry */

/** @param {Record<string, unknown>} [input] the request body or audit options that carry the local SEO details
 * @param {string} [targetUrl]
 * @param {{ allowPrivate?: boolean, limit?: number }} [options]
 * @returns {{ ok: false, error: string, input?: undefined } | { ok: true, input: LocalSeoFields }} */
export function parseLocalSeoInput(input = {}, targetUrl, options = {}) {
  const raw = input.localSeo || input.localSEO || input.local_seo || input.localSeoInput || input.location || {};
  const source =
    typeof raw === "object" && raw !== null && !Array.isArray(raw) ? /** @type {Record<string, unknown>} */ (raw) : {};
  const merged = {
    ...source,
    businessName:
      source.businessName ?? source.name ?? input.businessName ?? input.localBusinessName ?? input.business_name,
    phone: source.phone ?? source.phoneNumber ?? input.phone ?? input.localPhone ?? input.phone_number,
    address: source.address ?? source.napAddress ?? input.address ?? input.localAddress ?? input.business_address,
    googleBusinessProfileUrl:
      source.googleBusinessProfileUrl ??
      source.googleBusinessProfile ??
      source.gbpUrl ??
      source.gbp_url ??
      input.googleBusinessProfileUrl ??
      input.gbpUrl ??
      input.gbp_url,
    localKeywords: source.localKeywords ?? source.local_keywords ?? input.localKeywords ?? input.local_keywords,
    citations:
      source.citations ??
      source.citationRows ??
      source.citation_rows ??
      source.citationUrls ??
      source.citation_urls ??
      input.citations ??
      input.citationRows ??
      input.citation_rows ??
      input.citationUrls ??
      input.citation_urls,
    citationCsv: source.citationCsv ?? source.citation_csv ?? input.citationCsv ?? input.citation_csv,
    gridSize: source.gridSize ?? source.grid_size ?? input.gridSize ?? input.grid_size,
    gridSpacingKm: source.gridSpacingKm ?? source.grid_spacing_km ?? input.gridSpacingKm ?? input.grid_spacing_km
  };

  /** @type {LocalSeoFields} */
  const normalized = {
    businessName: cleanText(merged.businessName || "", 160),
    phone: cleanText(merged.phone || "", 80),
    address: cleanText(merged.address || "", 260),
    googleBusinessProfileUrl: normalizeHttpUrl(merged.googleBusinessProfileUrl || ""),
    localKeywords: parseKeywordInput(merged.localKeywords).slice(0, MAX_LOCAL_KEYWORDS),
    citationRows: []
  };
  const grid = gridSetting(merged.gridSize, merged.gridSpacingKm);
  normalized.gridSize = grid.size;
  normalized.gridSpacingKm = grid.spacingKm;

  if (
    normalized.googleBusinessProfileUrl &&
    !options.allowPrivate &&
    isPrivateHost(normalized.googleBusinessProfileUrl)
  ) {
    return {
      ok: false,
      error:
        "The Google Business Profile URL must be a public link. Copy the share link from Google Maps and try again."
    };
  }

  const citationSource = merged.citations ?? merged.citationCsv ?? "";
  const citationRows = parseCitationRows(citationSource);
  const seen = new Set();
  for (const row of citationRows) {
    if (normalized.citationRows.length >= MAX_CITATION_ROWS) break;
    const sourceUrl = normalizeHttpUrl(
      row.sourceUrl || row.source_url || row.citationUrl || row.citation_url || row.url || row.source || ""
    );
    if (!sourceUrl) continue;
    if (!options.allowPrivate && isPrivateHost(sourceUrl)) {
      return { ok: false, error: "Listing URLs must be public. Remove private or local URLs and try again." };
    }
    if (seen.has(sourceUrl)) continue;
    seen.add(sourceUrl);
    normalized.citationRows.push({
      id: `citation-${normalized.citationRows.length + 1}`,
      sourceUrl,
      expectedName: cleanText(row.businessName || row.business_name || row.name || normalized.businessName, 160),
      expectedPhone: cleanText(row.phone || row.phoneNumber || row.phone_number || normalized.phone, 80),
      expectedAddress: cleanText(row.address || row.napAddress || row.business_address || normalized.address, 260)
    });
  }

  normalized.enabled = Boolean(
    normalized.businessName ||
    normalized.phone ||
    normalized.address ||
    normalized.googleBusinessProfileUrl ||
    normalized.localKeywords.length ||
    normalized.citationRows.length
  );

  return { ok: true, input: normalized };
}

/** @param {Partial<LocalSeoFields>} [input] */
export function localSeoInputKey(input = {}) {
  return [
    input.businessName || "",
    input.phone || "",
    input.address || "",
    input.googleBusinessProfileUrl || "",
    ...(input.localKeywords || []).slice().sort(),
    Object.values(gridSetting(input.gridSize, input.gridSpacingKm)).join("x"),
    ...(input.citationRows || [])
      .map(
        (row) =>
          `${row.sourceUrl || ""}|${row.expectedName || ""}|${row.expectedPhone || ""}|${row.expectedAddress || ""}`
      )
      .sort()
  ].join("\n");
}

/** @param {Partial<LocalSeoFields>} [input] */
export function localSeoInputSummary(input = {}) {
  return {
    enabled: Boolean(input.enabled),
    has_business_name: Boolean(input.businessName),
    has_phone: Boolean(input.phone),
    has_address: Boolean(input.address),
    has_google_business_profile_url: Boolean(input.googleBusinessProfileUrl),
    local_keywords_count: (input.localKeywords || []).length,
    citation_rows_count: (input.citationRows || []).length
  };
}

/** @param {LocalSeoReport} [report] the audit report so far
 * @param {unknown} [input] the local SEO details the user entered
 * @param {{ allowPrivate?: boolean, limit?: number, fetcher?: AuditFetcher, privateAddressResolver?: PrivateDnsGuard | null }} [options] */
export async function buildLocalSeoAudit(report = {}, input = {}, options = {}) {
  const parsed = parseLocalSeoInput({ localSeo: input }, report.url || "", {
    allowPrivate: options.allowPrivate,
    limit: options.limit
  });
  if (!parsed.ok || !parsed.input.enabled) {
    return {
      status: "skipped",
      source: "self-serve-local-input",
      summary: { enabled: false },
      repairOpportunities: []
    };
  }

  const localInput = parsed.input;
  const siteChecks = buildSiteChecks(report, localInput);
  const citationRows = [];
  for (const row of localInput.citationRows || []) {
    citationRows.push(await inspectCitationRow(row, options.fetcher, options.privateAddressResolver));
  }
  const keywordChecks = buildKeywordChecks(report, localInput.localKeywords || []);
  const googleBusinessProfile = buildGoogleBusinessProfileCheck(report, localInput.googleBusinessProfileUrl);
  const repairOpportunities = localSeoRepairOpportunities({
    localInput,
    siteChecks,
    citationRows,
    keywordChecks,
    googleBusinessProfile
  });
  const summary = localSeoSummary({
    localInput,
    siteChecks,
    citationRows,
    keywordChecks,
    googleBusinessProfile,
    repairOpportunities
  });

  return {
    status: "ready",
    source: "self-serve-local-input",
    note: "The local SEO audit checks the business details and listing URLs you enter against your pages. It does not scrape private Google Business Profile data.",
    input: {
      businessName: localInput.businessName,
      phone: localInput.phone,
      address: localInput.address,
      googleBusinessProfileUrl: localInput.googleBusinessProfileUrl,
      localKeywords: localInput.localKeywords
    },
    summary,
    siteChecks,
    citationRows,
    keywordChecks,
    googleBusinessProfile,
    repairOpportunities
  };
}

/** @param {{ status?: string, summary?: { enabled?: boolean, napFieldsSupplied?: number, napFieldsFoundOnSite?: number, localSchemaFound?: boolean, googleBusinessProfileLinked?: boolean, citationRowsChecked?: number, citationIssues?: number, localKeywordsCovered?: number, localKeywordsChecked?: number }, repairOpportunities?: { priority?: number, severity?: string, title?: string, proof?: string, fix?: string, acceptance?: string }[] }} [audit] */
export function localSeoAuditBriefLines(audit = {}) {
  if (audit.status !== "ready") return [];
  const lines = [
    "## Local SEO audit",
    "",
    `Business NAP fields supplied: ${audit.summary?.napFieldsSupplied || 0}/3`,
    `NAP fields found on site: ${audit.summary?.napFieldsFoundOnSite || 0}/${audit.summary?.napFieldsSupplied || 0}`,
    `Local schema found: ${audit.summary?.localSchemaFound ? "yes" : "no"}`,
    `Google Business Profile linked from site: ${audit.summary?.googleBusinessProfileLinked ? "yes" : "no"}`,
    `Citation URLs checked: ${audit.summary?.citationRowsChecked || 0}`,
    `Citation mismatches: ${audit.summary?.citationIssues || 0}`,
    `Local keywords covered: ${audit.summary?.localKeywordsCovered || 0}/${audit.summary?.localKeywordsChecked || 0}`,
    ""
  ];

  if (audit.repairOpportunities?.length) {
    lines.push("### Local SEO repair actions", "");
    for (const item of audit.repairOpportunities.slice(0, 8)) {
      lines.push(
        `${item.priority}. [${String(item.severity).replace(/^./, (first) => first.toUpperCase())}] ${item.title}`
      );
      lines.push(`   Proof: ${item.proof}`);
      lines.push(`   Fix: ${item.fix}`);
      lines.push(`   Done when: ${item.acceptance}`);
    }
    lines.push("");
  } else {
    lines.push("No local SEO problems found in the details you entered.", "");
  }

  return lines;
}

/** @param {LocalSeoReport} report
 * @param {LocalSeoFields} input */
function buildSiteChecks(report, input) {
  const pages = report.pages || [];
  const ownLocations = ownLocationsFor(pages, input, report.url);
  /** @param {string} expected
   * @param {string} mode */
  const napCheck = (expected, mode) => {
    const matches = expected ? pagesMatchingText(pages, expected, mode) : [];
    return { expected, found: !expected || matches.length > 0, pages: matches.map(pageMatchSummary) };
  };
  const schemaTypes = pages.flatMap((page) => page.rendered?.schemaTypes || []);
  const normalizedSchemaTypes = schemaTypes.map((type) => String(type || "").toLowerCase());
  const localSchemaTypes = normalizedSchemaTypes.filter((type) => isLocalBusinessType(type));
  const organizationSchemaFound = normalizedSchemaTypes.includes("organization");

  return {
    businessName: napCheck(input.businessName, "phrase"),
    phone: napCheck(input.phone, "phone"),
    address: napCheck(input.address, "address"),
    schema: {
      found:
        localSchemaTypes.length > 0 ||
        pages.some(
          (page) => page.localSchema && (!page.localSchema.partnersOnly || ownLocations(page.localSchema).length)
        ),
      organizationSchemaFound,
      types: [...new Set(schemaTypes.filter(Boolean))],
      napMismatches: schemaNapMismatches(pages, input, ownLocations)
    }
  };
}

/** @param {string} value */
const lastDigits = (value) => digits(value).slice(-9);

function bareBrand(name = "") {
  const words = foldText(
    String(name)
      .replace(/&amp;/g, "&")
      .replace(/\s*[&+]\s*/g, " and ")
  ).replace(/^the\s+/, "");
  const bare = words.replace(LEGAL_SUFFIX, "");
  return !bare.includes(" ") && words.slice(bare.length).includes(" and ") ? words : bare;
}

/** @param {string} url
 * @param {string} [base] */
const siteHost = (url, base) => {
  try {
    return new URL(url, base).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

/** @param {AuditPage[]} pages
 * @param {LocalSeoFields} input
 * @param {string | undefined} baseUrl
 * @returns {(schema: LocalBusinessSchema | undefined) => SchemaNapEntry[]} the listed partner locations that are this business's own */
function ownLocationsFor(pages, input, baseUrl) {
  const brands = brandsFor(input.businessName || "", input.address || "");
  const host = siteHost(baseUrl || pages[0]?.url || "");
  /** @type {{ text: string, digits: string, squashed: string }[]} */
  let texts;
  /** @type {string} */
  let phones;
  /** @param {SchemaNapEntry} entry */
  const shown = (entry) => {
    texts ||= pages.map((page) => {
      const text = pageSearchText(page);
      return { text, digits: digits(text), squashed: text.replace(/\s+/g, "") };
    });
    phones ||= digits(pages.flatMap((page) => page.rendered?.phoneHrefs || []).join(" "));
    return (
      (host && entry.url && siteHost(entry.url, baseUrl) === host) ||
      (entry.telephones || []).some(
        (phone) => phoneInDigits(phones, phone) || texts.some((page) => phoneInDigits(page.digits, phone))
      ) ||
      (entry.addresses || []).some(
        (address) =>
          compact(address.postalCode || "").length >= 3 &&
          texts.some((page) => schemaAddressInText(page.text, address, page.squashed))
      )
    );
  };
  /** @type {Map<string, SchemaNapEntry[]>} */
  const seen = new Map();
  return (schema) => {
    if (!brands.length || !schema?.partnersOnly) return [];
    const key = JSON.stringify(schema.listed || []);
    if (!seen.has(key)) {
      const entries = (schema.listed || []).filter((entry) =>
        brands.some((brand) => ` ${bareBrand(entry.name)} `.includes(` ${brand} `))
      );
      seen.set(key, entries.some(shown) ? entries : []);
    }
    return /** @type {SchemaNapEntry[]} */ (seen.get(key));
  };
}

export function schemaPhoneDiffers(schemaPhone = "", expectedPhone = "") {
  const [found, expected] = [lastDigits(schemaPhone), lastDigits(expectedPhone)];
  return found.length >= 7 && expected.length >= 7 && found !== expected;
}

/** @param {string | undefined} value */
const compact = (value) => normalizeSearchText(value).replace(/\s+/g, "");

const POSTCODE_SHAPE =
  /^(\d{3}-\d{4}|\d{4}-\d{3}|\d{2}-\d{3}|\d{5}-\d{4}|\d{4,6}|\d{4}[a-z]{2}|[a-z]{1,2}\d[a-z\d]?|\d[a-z]{2}|[a-z]\d[a-z]|\d[a-z]\d|[a-z]\d{2}[a-z\d]{4})$/i;
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
const TOWN_FILLER = /^(city|of|the|town|county|borough|district)$/;
const UNIT_WORD = /^(suite|ste|unit|apt|apartment|flat|floor|level|room|rm|building|bldg|block|lot|no|#)$/i;

function enteredPostcodeTokens(expectedAddress = "") {
  const [first, ...rest] = String(expectedAddress).replace(/〒/g, " ").split(",");
  const parts = (rest.length ? rest.filter((part) => !/^\s*\d{1,5}[a-z]?\s*$/i.test(part)) : [first]).map((part) => {
    const words = part
      .trim()
      .replace(/#(?=\d)/g, "# ")
      .split(/\s+/);
    return words.filter((_, index) => !UNIT_WORD.test(words[index - 1] || ""));
  });
  if (!rest.length && /^\d{1,5}[a-z]?$/i.test(parts[0][0] || "")) parts[0].shift();
  const joined = parts.flatMap((words) =>
    STREET_PART.test(` ${words.join(" ").toLowerCase()}`)
      ? []
      : words.flatMap((word, index) =>
          (index === 0 || !rest.length) && /^\d{3}$/.test(word) && /^\d{2}$/.test(words[index + 1] || "")
            ? [`${word}${words[index + 1]}`]
            : []
        )
  );
  return [...parts.flat().map((token) => token.replace(/[.;]$/, "")), ...joined];
}

const zipPlusFour = (postal = "", expectedAddress = "") => {
  const zip = String(postal).match(/^\s*(\d{5})-?\d{4}\s*$/)?.[1];
  return Boolean(zip) && new RegExp(`(^|\\D)${zip}(?![\\d-])`).test(String(expectedAddress));
};

/** @param {SchemaAddress} [schemaAddress]
 * @param {string} [expectedAddress] */
export function schemaAddressDiffers(schemaAddress = {}, expectedAddress = "") {
  const expected = normalizeSearchText(expectedAddress);
  if (!expected) return false;
  const postal = compact(schemaAddress.postalCode || "");
  const enteredPostcode = enteredPostcodeTokens(expectedAddress).some((token) => POSTCODE_SHAPE.test(token));
  if (
    postal.length >= 3 &&
    enteredPostcode &&
    !compact(expectedAddress).includes(postal) &&
    !zipPlusFour(schemaAddress.postalCode, expectedAddress)
  )
    return true;
  const number = normalizeSearchText(schemaAddress.streetAddress || "").match(/\b\d+[a-z]?\b/)?.[0];
  /** @type {string[]} */
  const expectedNumbers = expected.match(/\b\d+[a-z]?\b/g) || [];
  return Boolean(number && expectedNumbers.length && !expectedNumbers.includes(number));
}

/** @param {SchemaAddress} [address] */
const addressLabel = (address = {}) => [address.streetAddress, address.postalCode].filter(Boolean).join(", ");

/** @param {string} text
 * @param {SchemaAddress} [address]
 * @param {string} [squashed] */
function schemaAddressInText(text, address = {}, squashed = text.replace(/\s+/g, "")) {
  const postal = compact(address.postalCode || "");
  const street = address.streetAddress || "";
  if (postal.length >= 3 && !squashed.includes(postal)) return false;
  return /\d/.test(street) || postal.length < 3 ? addressAppearsInText(text, street) : true;
}

const LEGAL_SUFFIX =
  /(\s+(ltd|limited|llc|inc|incorporated|co|company|corp|corporation|plc|gmbh|ag|sa|sarl|bv|pty|llp|lp|and|sons))+$/;

const HEAD_OFFICE = /^(head office|headquarters|head quarters|hq|main office|registered office)$/;
const CONTACT_PATH = /(^|\/)(contact|contact-us|kontakt|contacto|contatti|contactez-nous|find-us|visit-us)(\/|\.|$)/i;
const REGION_CODE = /^[A-Z]{2,3}$/;
const STREET_PART =
  /\s(house|court|estate|park|road|rd|street|st|avenue|ave|lane|ln|row|way|drive|dr|tower|plaza|building|centre|center|floor|place|pl|square|sq|close|crescent|terrace|boulevard|blvd|mews|hall|chambers|yard|wharf|parade|gardens|walk|hill)$/;
const OTHER_ADDRESS_CAP = 50;

const foldText = (value = "") =>
  String(value)
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/[^\p{L}\p{N}+]+/gu, " ")
    .trim();

function enteredTowns(address = "") {
  const parts = String(address).split(",");
  /** @param {string} part */
  const placeWords = (part) =>
    part
      .trim()
      .split(/\s+/)
      .filter((word) => word && !/\d/.test(word) && !REGION_CODE.test(word))
      .map(foldText)
      .filter(Boolean);
  /** @param {string[]} words */
  const endings = (words) => words.map((_, index) => words.slice(index).join(" "));
  if (parts.length > 1)
    return new Set(
      parts.slice(1).flatMap((part) => {
        const words = placeWords(part);
        return STREET_PART.test(` ${words.join(" ")}`) ? [] : [...endings(words), ...words.slice(0, 1)];
      })
    );
  const words = String(address).trim().split(/\s+/);
  while (words.length && (/\d/.test(words.at(-1) ?? "") || REGION_CODE.test(words.at(-1) ?? ""))) words.pop();
  /** @type {(string | undefined)[]} */
  const tail = [];
  while (words.length && !/\d/.test(words.at(-1) ?? "") && tail.length < 3) tail.unshift(words.pop());
  return new Set(endings(placeWords(tail.join(" "))));
}

function brandsFor(businessName = "", address = "") {
  const full = bareBrand(businessName);
  const towns = enteredTowns(address);
  for (const town of towns)
    for (const tail of [` ${town}`, ` of ${town}`, ` in ${town}`])
      if (full.endsWith(tail) && full.length > tail.length) return [full, full.slice(0, -tail.length)];
  return full ? [full] : [];
}

/** @param {SchemaAddress} [address] */
const napKey = (address = {}) =>
  compact(address.postalCode || "").length >= 3 ? compact(address.postalCode) : foldText(address.streetAddress || "");

/** @param {AuditPage[]} pages
 * @param {LocalSeoFields} input
 * @param {ReturnType<typeof ownLocationsFor>} ownLocations */
function schemaNapMismatches(pages, input, ownLocations) {
  const brands = brandsFor(input.businessName || "", input.address || "");
  const towns = enteredTowns(input.address || "");
  /** @param {string | undefined} name
   * @returns {string | null} */
  const placeOf = (name) => {
    const bare = bareBrand(name || "");
    if (!bare) return null;
    for (const brand of brands) {
      if (bare === brand) return "";
      if (bare.startsWith(`${brand} `)) return bare.slice(brand.length + 1);
      if (bare.endsWith(` ${brand}`)) return bare.slice(0, -brand.length - 1);
    }
    return null;
  };
  /** @param {string | undefined} name */
  const namedHead = (name) => {
    const place = placeOf(name);
    const rest = place && place.replace(/^((ltd|limited|llc|inc|plc|gmbh|co|company)\s+)+/, "");
    return place === "" || (place !== null && (HEAD_OFFICE.test(rest ?? "") || /^and \S+$/.test(place)));
  };
  /** @param {SchemaNap} [nap] */
  const isBusiness = (nap = {}) => {
    const phones = (nap.telephones || []).filter((value) => lastDigits(value).length >= 7);
    const addresses = nap.addresses || [];
    return (
      (phones.length > 0 || addresses.length > 0) &&
      phones.every((value) => !schemaPhoneDiffers(value, input.phone)) &&
      addresses.every((value) => !schemaAddressDiffers(value, input.address))
    );
  };
  /** @param {LocalBusinessSchema} schema */
  const unitNap = (schema) => {
    const units = schema.units || [];
    if (!units.length || isBusiness(schema.organization) || units.some(isBusiness)) return [];
    return units;
  };
  /** @param {SchemaNapEntry[]} list
   * @param {{ unit?: boolean, list?: boolean }} [extra]
   * @returns {NapEntry[]} */
  const group = (list, extra = {}) => {
    const branded = list.map((entry) => placeOf(entry.name) !== null);
    const business = list.map((entry, index) => branded[index] && isBusiness(entry));
    const besideHead = list.some((entry) => namedHead(entry.name));
    const besideBusiness = business.some(Boolean);
    return list.map((entry, index) => ({
      ...entry,
      ...extra,
      besideHead: extra.list ? besideHead : false,
      franchise: besideBusiness && branded[index] && !business[index]
    }));
  };
  /** @param {LocalBusinessSchema} schema
   * @returns {SchemaNapEntry[]} */
  const ownNodes = (schema) =>
    schema.nodes ||
    (schema.telephones || schema.addresses
      ? [
          {
            name: (schema.names || []).length === 1 ? schema.names?.[0] : "",
            telephones: schema.telephones,
            addresses: schema.addresses
          }
        ]
      : []);
  /** @type {Map<AuditPage, NapEntry[]>} */
  const entries = new Map(
    pages
      .filter(
        /** @returns {page is AuditPage & { localSchema: LocalBusinessSchema }} */
        (page) => Boolean(page.localSchema)
      )
      .map((page) => [
        page,
        [
          ...group(ownNodes(page.localSchema)),
          ...group(
            unitNap(page.localSchema).map((unit) => ({ ...unit, name: (unit.names || [])[0] || "" })),
            { unit: true }
          ),
          ...group(ownLocations(page.localSchema), { list: true })
        ]
      ])
  );
  const ownAddresses = new Set(
    [...entries.values()]
      .flat()
      .filter((entry) => entry.unit || placeOf(entry.name) !== null)
      .flatMap((entry) => (entry.addresses || []).filter((value) => schemaAddressDiffers(value, input.address)))
      .map(napKey)
      .filter(Boolean)
  );
  const severalPlaces = ownAddresses.size >= 2;
  const texts = pages.map((page) => pageSearchText(page));
  const squashed = texts.map((text) => text.replace(/\s+/g, ""));
  const withText = texts.map((text, index) => (text ? index : -1)).filter((index) => index >= 0);
  const contact = withText.filter((index) => {
    try {
      return CONTACT_PATH.test(new URL(pages[index].url || "", "https://site.invalid/").pathname);
    } catch {
      return false;
    }
  });
  /** @type {Map<string, boolean>} */
  const siteWideSeen = new Map();
  /** @param {SchemaAddress} value */
  const siteWide = (value) => {
    const key = JSON.stringify(value);
    if (!siteWideSeen.has(key)) {
      /** @param {number} index */
      const shown = (index) => schemaAddressInText(texts[index], value, squashed[index]);
      const needed = Math.max(2, Math.ceil(withText.length / 2));
      let count = 0;
      if (siteWideSeen.size < OTHER_ADDRESS_CAP)
        for (const index of withText) if (shown(index) && ++count >= needed) break;
      siteWideSeen.set(key, count >= needed || contact.some(shown));
    }
    return siteWideSeen.get(key);
  };
  /** @param {NapEntry} entry
   * @param {number} index */
  const ownPage = (entry, index) =>
    (entry.addresses || []).some((value) => schemaAddressInText(texts[index], value, squashed[index])) ||
    (entry.telephones || []).some((value) =>
      phoneAppearsInText([texts[index], ...(pages[index].rendered?.phoneHrefs || [])].join(" "), value)
    );
  /** @param {string} place */
  const townNamed = (place) =>
    towns.has(place) || (/ \S{2,3}$/.test(place) && towns.has(place.replace(/ \S{2,3}$/, "")));
  /** @param {NapEntry} entry
   * @param {number} index */
  const printedTown = (entry, index) =>
    (entry.addresses || []).flatMap((value) => {
      const street = foldText(value.streetAddress || "");
      const text = foldText(texts[index] || "");
      const at = street && /\d/.test(street) ? text.indexOf(street) : -1;
      if (at < 0) return [];
      const before = text
        .slice(Math.max(0, at - 40), at)
        .split(" ")
        .filter(Boolean)
        .slice(-3);
      return [
        ...before,
        ...text
          .slice(at + street.length, at + street.length + 40)
          .split(" ")
          .slice(0, 4)
      ];
    });
  const homeIndex = Math.max(
    0,
    pages.findIndex((page) => {
      try {
        return new URL(page.url || "", "https://site.invalid/").pathname === "/";
      } catch {
        return false;
      }
    })
  );
  const homeNames = new Set((entries.get(pages[homeIndex]) || []).map((entry) => bareBrand(entry.name || "")));
  /** @param {NapEntry} entry
   * @param {string} place
   * @param {number} index */
  const namedForItsTown = (entry, place, index) => {
    if (homeNames.has(bareBrand(entry.name || "")) && !ownPage(entry, index)) return false;
    if (
      (entry.addresses || []).length &&
      !(entry.addresses || []).some((value) => schemaAddressDiffers(value, input.address))
    )
      return false;
    const words = [...foldText(entry.locality || "").split(" "), ...printedTown(entry, index)].filter(
      (word) =>
        (word.length >= 3 || UNSPACED.test(word)) && !/\d/.test(word) && !towns.has(word) && !TOWN_FILLER.test(word)
    );
    /** @param {string} part
     * @param {string} word */
    const sameTown = (part, word) =>
      part === word ||
      (word.length >= 4 && part.startsWith(word)) ||
      (UNSPACED.test(word) && word.length >= 2 && part.slice(0, 2) === word.slice(0, 2));
    return place.split(" ").some((part) => !towns.has(part) && words.some((word) => sameTown(part, word)));
  };
  /** @type {Map<NapEntry, string>} */
  const kinds = new Map();
  /** @param {NapEntry} entry
   * @param {number} index */
  const kind = (entry, index) => {
    if (kinds.has(entry)) return /** @type {string} */ (kinds.get(entry));
    const place = placeOf(entry.name);
    let result;
    if (place === null) {
      const addresses = entry.addresses || [];
      if (HEAD_OFFICE.test(bareBrand(entry.name || ""))) result = "head";
      else if (entry.unit && entry.name && severalPlaces) result = "branch";
      else if (addresses.some((value) => !schemaAddressDiffers(value, input.address))) result = "head";
      else result = addresses.some(siteWide) ? "excused" : "other";
    } else if (!entry.besideHead && townNamed(place)) result = "head";
    else if (entry.franchise) result = "branch";
    else if (namedHead(entry.name)) result = "head";
    else result = severalPlaces || namedForItsTown(entry, place, index) ? "branch" : "head";
    kinds.set(entry, result);
    return result;
  };
  const rows = [];
  for (const [page, list] of entries) {
    const index = pages.indexOf(page);
    const checked = list.filter((entry) => ["head", "other"].includes(kind(entry, index)));
    /** @template {"telephones" | "addresses"} K
     * @param {K} key
     * @param {(value: NonNullable<SchemaNap[K]>[number]) => boolean} test */
    const differs = (key, test) =>
      checked.flatMap((entry) => /** @type {NonNullable<SchemaNap[K]>[number][]} */ (entry[key] || [])).find(test);
    const phone = input.phone && differs("telephones", (value) => schemaPhoneDiffers(value, input.phone));
    const address = input.address && differs("addresses", (value) => schemaAddressDiffers(value, input.address));
    if (phone || address)
      rows.push({
        url: page.url || "",
        label: pageLabel(page.url || ""),
        ...(phone ? { phone: { markup: phone, expected: input.phone } } : {}),
        ...(address ? { address: { markup: addressLabel(address), expected: input.address } } : {})
      });
  }
  return rows.slice(0, 20);
}

/** @param {LocalSeoReport} report
 * @param {string[]} [keywords] */
const buildKeywordChecks = (report, keywords = []) =>
  keywords.map((keyword) => {
    const pages = pagesMatchingText(report.pages || [], keyword, "phrase");
    return { keyword, found: pages.length > 0, pages: pages.map(pageMatchSummary) };
  });

/** @param {LocalSeoReport} report
 * @param {string} [url] */
function buildGoogleBusinessProfileCheck(report, url = "") {
  if (!url) return { provided: false, linkedFromSite: false, url: "" };
  const links = (report.pages || []).flatMap((page) =>
    (page.rendered?.externalLinks || []).map((link) => ({ ...link, pageUrl: page.url }))
  );
  const match = links.find((link) => isGoogleBusinessProfileMatch(link.href, url));
  return {
    provided: true,
    url,
    linkedFromSite: Boolean(match),
    proof: match ? `${match.pageUrl} links to ${match.href}.` : `No rendered page linked to ${url}.`
  };
}

/** @param {CitationRow} row
 * @param {AuditFetcher | undefined} fetcher
 * @param {PrivateDnsGuard | null | undefined} privateAddressResolver */
async function inspectCitationRow(row, fetcher, privateAddressResolver) {
  const source = await fetchCitation(row.sourceUrl, fetcher, privateAddressResolver);
  const text = normalizeSearchText(source.text || "");
  /** @param {string} expected
   * @param {(text: string, expected: string) => boolean} appears */
  const check = (expected, appears) =>
    expected ? { expected, found: appears(text, expected) } : { expected: "", found: true };
  const checks = {
    name: check(row.expectedName, textIncludesPhrase),
    phone: check(row.expectedPhone, phoneAppearsInText),
    address: check(row.expectedAddress, addressAppearsInText)
  };
  const mismatches = Object.entries(checks)
    .filter(([, check]) => check.expected && !check.found)
    .map(([key]) => key);
  return {
    ...row,
    sourceStatus: source.status,
    sourceOk: source.ok,
    sourceError: source.error || "",
    checks,
    mismatches,
    ok: source.ok && mismatches.length === 0,
    proof: citationProof(row, source, mismatches)
  };
}

/** @param {string} url
 * @param {AuditFetcher | undefined} fetcher
 * @param {PrivateDnsGuard | null | undefined} privateAddressResolver */
async function fetchCitation(url, fetcher, privateAddressResolver) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const { response } = await fetchPublicUrl(
      fetcher,
      url,
      {
        headers: {
          accept: "text/html,text/plain,application/xhtml+xml",
          "user-agent": "SEOFixKit/0.9 (+https://seofixkit.com/bot; local-seo-proof-audit)"
        },
        signal: controller.signal
      },
      { privateAddressResolver }
    );
    const contentType = response.headers?.get?.("content-type") || "";
    const body =
      contentType.includes("text") || contentType.includes("html") || contentType.includes("xhtml")
        ? (await response.text()).slice(0, MAX_CITATION_TEXT_BYTES)
        : "";
    return { ok: response.ok, status: response.status, text: stripTags(body) };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      text: "",
      error: /** @type {{ message?: string } | null | undefined} */ (error)?.message || "Could not fetch citation page."
    };
  } finally {
    clearTimeout(timeout);
  }
}

/** @typedef {{ localInput: LocalSeoFields, siteChecks: ReturnType<typeof buildSiteChecks>, citationRows: Awaited<ReturnType<typeof inspectCitationRow>>[], keywordChecks: ReturnType<typeof buildKeywordChecks>, googleBusinessProfile: ReturnType<typeof buildGoogleBusinessProfileCheck> }} LocalSeoChecks */

/** @param {LocalSeoChecks} checks */
function localSeoRepairOpportunities({ localInput, siteChecks, citationRows, keywordChecks, googleBusinessProfile }) {
  const items = [];
  const missingNap = [];
  if (localInput.businessName && !siteChecks.businessName.found) missingNap.push("business name");
  if (localInput.phone && !siteChecks.phone.found) missingNap.push("phone");
  if (localInput.address && !siteChecks.address.found) missingNap.push("address");
  if (missingNap.length) {
    items.push({
      severity: "warning",
      title: "Local SEO NAP is missing from audited pages",
      proof: `Supplied ${missingNap.join(", ")} was not found in the rendered pages crawled.`,
      fix: "Show your business name, phone and address on the contact page or in the footer, exactly as they are.",
      acceptance: "Rerun the audit. Your name, address and phone each appear on at least one page.",
      estimatedEffort: "30-90 min",
      workType: "content"
    });
  }

  const localIntent = Boolean(localInput.businessName || localInput.phone || localInput.address);
  if (localIntent && !siteChecks.schema.found) {
    items.push({
      severity: "warning",
      title: "LocalBusiness schema is missing",
      proof: siteChecks.schema.types.length
        ? `Rendered schema types found: ${siteChecks.schema.types.join(", ")}. No LocalBusiness schema type was found.`
        : "No LocalBusiness schema found on the pages checked.",
      fix: "Add LocalBusiness JSON-LD with the same name, address, phone, area served, URL and profile links (sameAs) shown on the page.",
      acceptance: "The JSON-LD uses LocalBusiness or a subtype and matches what the page shows.",
      estimatedEffort: "30-90 min",
      workType: "technical"
    });
  }

  const markupMismatches = siteChecks.schema.napMismatches || [];
  if (markupMismatches.length) {
    const first = markupMismatches[0];
    const fields = [first.phone && "phone", first.address && "address"].filter(Boolean);
    const differences = [
      first.phone && `phone "${first.phone.markup}" instead of "${first.phone.expected}"`,
      first.address && `address "${first.address.markup}" instead of "${first.address.expected}"`
    ].filter(Boolean);
    items.push({
      severity: "warning",
      title: "Your LocalBusiness markup has a different phone or address from your business",
      proof: `${markupMismatches.length} page${markupMismatches.length === 1 ? " carries" : "s carry"} LocalBusiness JSON-LD that disagrees with your business details. ${first.url} has ${differences.join(" and ")}.`,
      fix: `Change the ${fields.join(" and ")} in the LocalBusiness JSON-LD to match your business exactly, so Google and AI answers don't show two versions.`,
      acceptance: "Rerun the audit. The LocalBusiness JSON-LD phone and address match your business details.",
      estimatedEffort: "15-30 min",
      workType: "technical",
      pageUrl: first.url,
      pageLabel: first.label,
      snippet: JSON.stringify({
        ...(first.phone ? { telephone: first.phone.expected } : {}),
        ...(first.address ? { address: first.address.expected } : {})
      })
    });
  }

  if (googleBusinessProfile.provided && !googleBusinessProfile.linkedFromSite) {
    items.push({
      severity: "notice",
      title: "Google Business Profile is not linked from the site",
      proof: googleBusinessProfile.proof,
      fix: "Link to your Google Business Profile or Maps listing from the contact page or footer.",
      acceptance: "A page on your site links to your Google Business Profile.",
      estimatedEffort: "15-30 min",
      workType: "content"
    });
  }

  const unreachable = citationRows.filter((row) => !row.sourceOk);
  if (unreachable.length) {
    items.push({
      severity: "warning",
      title: "Local citation URLs could not be verified",
      proof: `${unreachable.length} citation URL${unreachable.length === 1 ? "" : "s"} failed live fetch. Example: ${unreachable[0].proof}`,
      fix: "Fix or replace each dead listing, or remove it from your list.",
      acceptance: "Each listing URL loads on rerun.",
      estimatedEffort: "30-90 min",
      workType: "review"
    });
  }

  const mismatched = citationRows.filter((row) => row.sourceOk && row.mismatches.length);
  if (mismatched.length) {
    items.push({
      severity: "warning",
      title: "Local citations have NAP mismatches",
      proof: `${mismatched.length} citation URL${mismatched.length === 1 ? "" : "s"} missed supplied NAP fields. Example: ${mismatched[0].sourceUrl} missing ${mismatched[0].mismatches.join(", ")}.`,
      fix: "Update each directory listing so the name, phone and address match the ones you entered exactly.",
      acceptance: "Rerun the audit. Each listing shows your name, address and phone.",
      estimatedEffort: "45-120 min",
      workType: "review"
    });
  }

  const missingKeywords = keywordChecks.filter((item) => !item.found);
  if (missingKeywords.length) {
    items.push({
      severity: "notice",
      title: "Local keyword coverage is thin",
      proof: `${missingKeywords.length} supplied local keyword${missingKeywords.length === 1 ? "" : "s"} ${forCount(missingKeywords.length, "was", "were")} not found in rendered page copy. Example: ${missingKeywords[0].keyword}`,
      fix: "Mention the services and places you cover in plain sentences on the right page. Don't repeat exact phrases just for search.",
      acceptance: "Rerun the audit. Your main services and locations appear in the page text.",
      estimatedEffort: "30-90 min",
      workType: "content"
    });
  }

  return items.map((item, index) => ({
    priority: index + 1,
    confidence: item.title.includes("Citation") || item.title.includes("keyword") ? "needs-review" : "verified",
    source: null,
    snippet: null,
    pageUrl: null,
    pageLabel: null,
    ...item
  }));
}

/** @param {LocalSeoChecks & { repairOpportunities: unknown[] }} checks */
function localSeoSummary({
  localInput,
  siteChecks,
  citationRows,
  keywordChecks,
  googleBusinessProfile,
  repairOpportunities
}) {
  const napChecks = [siteChecks.businessName, siteChecks.phone, siteChecks.address].filter((check) => check.expected);
  return {
    enabled: true,
    napFieldsSupplied: napChecks.length,
    napFieldsFoundOnSite: napChecks.filter((check) => check.found).length,
    localSchemaFound: Boolean(siteChecks.schema.found),
    organizationSchemaFound: Boolean(siteChecks.schema.organizationSchemaFound),
    googleBusinessProfileProvided: Boolean(localInput.googleBusinessProfileUrl),
    googleBusinessProfileLinked: Boolean(googleBusinessProfile.linkedFromSite),
    citationRowsChecked: citationRows.length,
    citationRowsPassed: citationRows.filter((row) => row.ok).length,
    citationIssues: citationRows.filter((row) => !row.ok).length,
    localKeywordsChecked: keywordChecks.length,
    localKeywordsCovered: keywordChecks.filter((item) => item.found).length,
    repairOpportunityCount: repairOpportunities.length
  };
}

/** @param {AuditPage[]} [pages] */
function pagesMatchingText(pages = [], expected = "", mode = "phrase") {
  if (!expected) return [];
  return pages
    .map((page) => ({ page, text: pageSearchText(page) }))
    .filter(({ text }) => {
      if (mode === "phone") return phoneAppearsInText(text, expected);
      if (mode === "address") return addressAppearsInText(text, expected);
      return textIncludesPhrase(text, expected);
    });
}

/** @param {AuditPage} [page] */
function pageSearchText(page = {}) {
  const rendered = page.rendered || {};
  return normalizeSearchText(
    [
      rendered.title,
      rendered.description,
      ...(rendered.h1s || []),
      ...(rendered.headings || []).map((heading) => heading.text),
      ...(rendered.links || []).map((link) => link.text),
      rendered.bodyText,
      rendered.bodySample
    ]
      .filter(Boolean)
      .join(" ")
  );
}

/** @param {{ page: AuditPage }} match */
const pageMatchSummary = ({ page }) => ({ url: page.url || "", label: pageLabel(page.url || "") });

function textIncludesPhrase(normalizedText = "", expected = "") {
  const normalizedExpected = normalizeSearchText(expected);
  return Boolean(normalizedExpected && normalizedText.includes(normalizedExpected));
}

function phoneAppearsInText(normalizedText = "", expectedPhone = "") {
  return phoneInDigits(digits(normalizedText), expectedPhone);
}

function phoneInDigits(textDigits = "", expectedPhone = "") {
  const expectedDigits = digits(expectedPhone);
  if (expectedDigits.length < 7) return false;
  if (textDigits.includes(expectedDigits)) return true;
  const localExpected = expectedDigits.slice(-10);
  return localExpected.length >= 7 && textDigits.includes(localExpected);
}

function addressAppearsInText(normalizedText = "", expectedAddress = "") {
  const normalizedAddress = normalizeSearchText(expectedAddress);
  if (!normalizedAddress) return false;
  if (normalizedText.includes(normalizedAddress)) return true;
  const tokens = normalizedAddress.split(" ").filter((token) => token.length > 2);
  if (tokens.length < 3) return false;
  const matched = tokens.filter((token) => normalizedText.includes(token));
  return matched.length >= Math.min(tokens.length, 5);
}

/** @param {CitationRow} row
 * @param {Awaited<ReturnType<typeof fetchCitation>>} source
 * @param {string[]} mismatches */
function citationProof(row, source, mismatches) {
  if (!source.ok) return `${row.sourceUrl} returned ${source.status || source.error || "no response"}.`;
  if (mismatches.length) return `${row.sourceUrl} returned ${source.status}, but missing ${mismatches.join(", ")}.`;
  return `${row.sourceUrl} returned ${source.status} and included the supplied NAP fields.`;
}

/** @param {unknown} [input] */
function parseKeywordInput(input = "") {
  if (Array.isArray(input)) return uniqueClean(input.map((item) => cleanText(item, 120)).filter(Boolean));
  return uniqueClean(
    String(input || "")
      .split(/[\n,]+/)
      .map((item) => cleanText(item, 120))
      .filter(Boolean)
  );
}

/** @param {unknown} [input]
 * @returns {Record<string, unknown>[]} */
function parseCitationRows(input = "") {
  if (Array.isArray(input)) {
    return input.map((row) => (typeof row === "string" ? { sourceUrl: row } : row)).filter(Boolean);
  }
  const text = String(input || "").trim();
  if (!text) return [];
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const first = splitDelimitedLine(lines[0]);
  const hasHeader = first.some((cell) =>
    /^(url|source|source_url|citation_url|name|business_name|phone|address)$/i.test(cell)
  );
  const headers = hasHeader ? first.map(normalizeHeader) : ["sourceUrl", "businessName", "phone", "address"];
  const dataLines = hasHeader ? lines.slice(1) : lines;
  return dataLines.map((line) => {
    const cells = splitDelimitedLine(line);
    return headers.reduce((row, header, index) => {
      row[header] = cells[index] || "";
      return row;
    }, /** @type {Record<string, string>} */ ({}));
  });
}

function normalizeHeader(value = "") {
  const key = String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  /** @type {Record<string, string>} */
  const aliases = {
    url: "sourceUrl",
    source: "sourceUrl",
    source_url: "sourceUrl",
    citation_url: "sourceUrl",
    citation: "sourceUrl",
    name: "businessName",
    business_name: "businessName",
    phone_number: "phone",
    nap_phone: "phone",
    business_address: "address",
    nap_address: "address"
  };
  return aliases[key] || key;
}

function isGoogleBusinessProfileMatch(linkValue = "", expectedValue = "") {
  try {
    const link = new URL(linkValue);
    const expected = new URL(expectedValue);
    const linkClean = stripTrailingSlash(link.href);
    const expectedClean = stripTrailingSlash(expected.href);
    if (linkClean === expectedClean) return true;
    const expectedCid = expected.searchParams.get("cid");
    if (expectedCid && link.searchParams.get("cid") === expectedCid) return true;
    if (!isGoogleMapsHost(link.hostname) || !isGoogleMapsHost(expected.hostname)) return false;
    return expected.pathname !== "/" && stripTrailingSlash(link.pathname) === stripTrailingSlash(expected.pathname);
  } catch {
    return false;
  }
}

function isGoogleMapsHost(hostname = "") {
  const host = hostname.toLowerCase();
  return (
    host.includes("google.") || host === "maps.app.goo.gl" || host.endsWith(".maps.app.goo.gl") || host === "g.page"
  );
}

const normalizeSearchText = (value = "") =>
  String(value || "")
    .toLowerCase()
    .replace(/&amp;/g, "&")
    .replace(/[^a-z0-9+]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const stripTags = (value = "") =>
  stripRawTextBlocks(String(value), ["script", "style"], " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, MAX_CITATION_TEXT_BYTES);

/** @param {string[]} [values] */
const uniqueClean = (values = []) => [...new Set(values.map((item) => cleanText(item, 200)).filter(Boolean))];

const digits = (value = "") => String(value || "").replace(/\D+/g, "");

const stripTrailingSlash = (value = "") => String(value || "").replace(/\/$/, "");

function pageLabel(url = "") {
  try {
    const parsed = new URL(url);
    return parsed.pathname === "/" ? "home" : parsed.pathname;
  } catch {
    return url || "page";
  }
}
