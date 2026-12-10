import { stripRawTextBlocks } from "./html.js";
import { gridSetting } from "./local-rank-grid.js";
import { fetchPublicUrl, isPrivateHost, normalizeHttpUrl } from "./url-safety.js";
import { cleanText, splitDelimitedLine } from "./text.js";
import { isLocalBusinessType } from "./local-business-types.js";

const MAX_CITATION_ROWS = 30;
const MAX_LOCAL_KEYWORDS = 30;
const FETCH_TIMEOUT_MS = 7000;
const MAX_CITATION_TEXT_BYTES = 250_000;

export function parseLocalSeoInput(input = {}, targetUrl, options = {}) {
  const raw = input.localSeo || input.localSEO || input.local_seo || input.localSeoInput || input.location || {};
  const source = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {};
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
      lines.push(`${item.priority}. [${item.severity}] ${item.title}`);
      lines.push(`   Proof: ${item.proof}`);
      lines.push(`   Fix: ${item.fix}`);
      lines.push(`   Acceptance check: ${item.acceptance}`);
    }
    lines.push("");
  } else {
    lines.push("No local SEO problems found in the details you entered.", "");
  }

  return lines;
}

function buildSiteChecks(report, input) {
  const pages = report.pages || [];
  const ownLocations = ownLocationsFor(pages, input, report.url);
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

const lastDigits = (value) => digits(value).slice(-9);

function bareBrand(name = "") {
  const words = normalizeSearchText(
    String(name)
      .replace(/&amp;/g, "&")
      .replace(/\s*[&+]\s*/g, " and ")
  ).replace(/^the\s+/, "");
  const bare = words.replace(LEGAL_SUFFIX, "");
  return !bare.includes(" ") && words.slice(bare.length).includes(" and ") ? words : bare;
}

const siteHost = (url, base) => {
  try {
    return new URL(url, base).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

function ownLocationsFor(pages, input, baseUrl) {
  const brand = bareBrand(input.businessName || "");
  const host = siteHost(baseUrl || pages[0]?.url || "");
  let texts;
  let phones;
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
  const seen = new Map();
  return (schema) => {
    if (!brand || !schema?.partnersOnly) return [];
    const key = JSON.stringify(schema.listed || []);
    if (!seen.has(key)) {
      const entries = (schema.listed || []).filter((entry) => ` ${bareBrand(entry.name)} `.includes(` ${brand} `));
      seen.set(key, entries.some(shown) ? entries : []);
    }
    return seen.get(key);
  };
}

export function schemaPhoneDiffers(schemaPhone = "", expectedPhone = "") {
  const [found, expected] = [lastDigits(schemaPhone), lastDigits(expectedPhone)];
  return found.length >= 7 && expected.length >= 7 && found !== expected;
}

const compact = (value) => normalizeSearchText(value).replace(/\s+/g, "");

export function schemaAddressDiffers(schemaAddress = {}, expectedAddress = "") {
  const expected = normalizeSearchText(expectedAddress);
  if (!expected) return false;
  const postal = compact(schemaAddress.postalCode || "");
  if (postal.length >= 3 && !compact(expectedAddress).includes(postal)) return true;
  const number = normalizeSearchText(schemaAddress.streetAddress || "").match(/\b\d+[a-z]?\b/)?.[0];
  const expectedNumbers = expected.match(/\b\d+[a-z]?\b/g) || [];
  return Boolean(number && expectedNumbers.length && !expectedNumbers.includes(number));
}

const addressLabel = (address = {}) => [address.streetAddress, address.postalCode].filter(Boolean).join(", ");

function schemaAddressInText(text, address = {}, squashed = text.replace(/\s+/g, "")) {
  const postal = compact(address.postalCode || "");
  const street = address.streetAddress || "";
  if (postal.length >= 3 && !squashed.includes(postal)) return false;
  return /\d/.test(street) || postal.length < 3 ? addressAppearsInText(text, street) : true;
}

const LEGAL_SUFFIX =
  /(\s+(ltd|limited|llc|inc|incorporated|co|company|corp|corporation|plc|gmbh|ag|sa|sarl|bv|pty|llp|lp|and|sons))+$/;

function schemaNapMismatches(pages, input, ownLocations) {
  const current = new Map(pages.map((page) => [page, currentText(page, input)]));
  const texts = new Map(pages.map((page) => [page, current.get(page).kept]));
  const withText = [...texts.values()].filter(Boolean);
  const brand = bareBrand(input.businessName || "");
  const branchStyle = (name) => {
    const bare = bareBrand(name);
    return brand && bare.startsWith(`${brand} `) ? bare : "";
  };
  const branchNames = new Set(
    pages.flatMap((page) => (page.localSchema?.names || []).map(branchStyle)).filter(Boolean)
  );
  const headOfficeMarkup = pages.some((page) => {
    const schema = page.localSchema;
    if (!schema || (schema.names || []).some(branchStyle)) return false;
    const phones = (schema.telephones || []).filter((value) => lastDigits(value).length >= 7);
    const addresses = schema.addresses || [];
    if (!phones.length && !addresses.length) return false;
    return (
      phones.every((value) => !schemaPhoneDiffers(value, input.phone)) &&
      addresses.every((value) => !schemaAddressDiffers(value, input.address))
    );
  });
  const listedAddresses = [
    ...new Map(
      pages
        .flatMap((page) => page.localSchema?.addresses || [])
        .filter((address) => compact(address.postalCode || "").length >= 3)
        .map((address) => [compact(address.postalCode), address])
    ).values()
  ];
  const listsSeveral = withText.some(
    (text) =>
      listedAddresses.filter((address) => schemaAddressInText(text, address)).length +
        (input.address &&
        addressAppearsInText(text, input.address) &&
        !listedAddresses.some((address) => compact(input.address).includes(compact(address.postalCode)))
          ? 1
          : 0) >=
      2
  );
  const severalLocations = branchNames.size + (headOfficeMarkup ? 1 : 0) >= 2 || listsSeveral;
  const branchName = (schema) => severalLocations && (schema.names || []).some(branchStyle);
  const headline = (page) =>
    normalizeSearchText([page.rendered?.title, ...(page.rendered?.h1s || [])].filter(Boolean).join(" "));
  const phoneTexts = new Map(
    pages.map((page) => {
      const { kept, dropped } = current.get(page);
      const hrefs = (page.rendered?.phoneHrefs || []).filter(
        (href) => !phoneAppearsInText(dropped, href) || phoneAppearsInText(kept, href)
      );
      return [page, [kept, ...hrefs].join(" ")];
    })
  );
  const shownAnywhere = (inText, phone) => pages.some((page) => inText((phone ? phoneTexts : texts).get(page)));
  const ownBranch = (page, inText, headOfficeInText, phone) => {
    if (branchName(page.localSchema)) return shownAnywhere(inText, phone);
    const text = texts.get(page);
    if (!inText(text)) return false;
    return inText(headline(page)) || !withText.every(inText) || headOfficeInText(text);
  };
  const isBusiness = (nap = {}) => {
    const phones = (nap.telephones || []).filter((value) => lastDigits(value).length >= 7);
    const addresses = nap.addresses || [];
    return (
      (phones.length > 0 || addresses.length > 0) &&
      phones.every((value) => !schemaPhoneDiffers(value, input.phone)) &&
      addresses.every((value) => !schemaAddressDiffers(value, input.address))
    );
  };
  const unitNap = (schema) => {
    const units = schema.units || [];
    if (!units.length || isBusiness(schema.organization) || units.some(isBusiness)) return [];
    return units;
  };
  const enteredTown = ` ${normalizeSearchText(
    String(input.address || "")
      .split(",")
      .slice(1)
      .join(" ") ||
      input.address ||
      ""
  )} `;
  const inTown = (value) =>
    normalizeSearchText(value)
      .split(" ")
      .some((word) => word.length > 2 && enteredTown.includes(` ${word} `));
  const homes = new Map();
  const homeEntry = (entries) => {
    const key = JSON.stringify(entries);
    if (homes.has(key)) return homes.get(key);
    const place = (entry) => bareBrand(entry.name).replace(new RegExp(`^.*?\\b${brand}\\b`), "");
    const byPostcode = entries.find((entry) =>
      (entry.addresses || []).some(
        (address) =>
          compact(address.postalCode || "").length >= 3 &&
          compact(input.address || "").includes(compact(address.postalCode))
      )
    );
    const withPhone = entries.filter((entry) =>
      (entry.telephones || []).some((value) => input.phone && !schemaPhoneDiffers(value, input.phone))
    );
    const enteredStreet = ` ${normalizeSearchText(input.address || "")} `;
    const byStreet = entries.find((entry) =>
      (entry.addresses || []).some(
        (address) =>
          /\d/.test(address.streetAddress || "") &&
          enteredStreet.includes(` ${normalizeSearchText(address.streetAddress)} `)
      )
    );
    const inEnteredTown = entries.filter((entry) => inTown(entry.locality) || inTown(place(entry)));
    const phoneInTown = withPhone.filter((entry) => inEnteredTown.includes(entry));
    const namedForTown = (entry) => {
      const words = normalizeSearchText(place(entry)).split(" ").filter(Boolean);
      return words.length > 0 && words.every((word) => enteredTown.includes(` ${word} `));
    };
    const onlyOne = (list) => {
      if (list.length < 2) return list[0] || null;
      const named = list.filter(namedForTown);
      return named.length === 1 ? named[0] : null;
    };
    const home =
      byPostcode ||
      (withPhone.length === 1 ? withPhone[0] : null) ||
      byStreet ||
      onlyOne(phoneInTown) ||
      onlyOne(inEnteredTown);
    homes.set(key, home ? [home] : []);
    return homes.get(key);
  };
  const rows = [];
  for (const page of pages) {
    const schema = page.localSchema;
    if (!schema) continue;
    const units = [...unitNap(schema), ...homeEntry(ownLocations(schema))];
    const differs = (key, test, inText, headOfficeInText, phone) =>
      (schema[key] || []).find(
        (value) => test(value) && !ownBranch(page, (text) => inText(text, value), headOfficeInText, phone)
      ) ||
      units
        .flatMap((unit) => unit[key] || [])
        .find((value) => test(value) && !shownAnywhere((text) => inText(text, value), phone));
    const phone =
      input.phone &&
      differs(
        "telephones",
        (value) => schemaPhoneDiffers(value, input.phone),
        phoneAppearsInText,
        (text) => phoneAppearsInText(text, input.phone),
        true
      );
    const address =
      input.address &&
      differs(
        "addresses",
        (value) => schemaAddressDiffers(value, input.address),
        schemaAddressInText,
        (text) => addressAppearsInText(text, input.address),
        false
      );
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

const buildKeywordChecks = (report, keywords = []) =>
  keywords.map((keyword) => {
    const pages = pagesMatchingText(report.pages || [], keyword, "phrase");
    return { keyword, found: pages.length > 0, pages: pages.map(pageMatchSummary) };
  });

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

async function inspectCitationRow(row, fetcher, privateAddressResolver) {
  const source = await fetchCitation(row.sourceUrl, fetcher, privateAddressResolver);
  const text = normalizeSearchText(source.text || "");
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
    return { ok: false, status: 0, text: "", error: error?.message || "Could not fetch citation page." };
  } finally {
    clearTimeout(timeout);
  }
}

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
      proof: `${missingKeywords.length} supplied local keyword${missingKeywords.length === 1 ? "" : "s"} were not found in rendered page copy. Example: ${missingKeywords[0].keyword}`,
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

const wordsPattern = (words) => new RegExp(words.map((word) => `(?<![\\p{L}])${word}(?![\\p{L}])`).join("|"), "iu");

const MONTH_NAMES = [
  "jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec",
  "january|february|march|april|june|july|august|september|october|november|december",
  "januar|februar|märz|mai|juni|juli|oktober|dezember",
  "janvier|février|mars|avril|juin|juillet|août|septembre|octobre|novembre|décembre",
  "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre",
  "januari|februari|maart|mei|augustus",
  "gennaio|febbraio|aprile|maggio|giugno|luglio|settembre|ottobre|dicembre"
].join("|");
const DATE_AHEAD = `(?!(?:\\d{1,2}(?:st|nd|rd|th|er|e|\\.|º)?\\s+)?(?:${MONTH_NAMES})(?![\\p{L}])|today|now|monday|tuesday|wednesday|thursday|friday|saturday|sunday)`;
const ARTICLE = "(?:(?:the|der|die|dem|den|la|le|l'|el|het|il|lo)\\s+)?";
const OLD_START = `${DATE_AHEAD}(?:${[
  "(?:unit|units|suite|ste\\.?|flat|apt\\.?|apartment|no\\.?|number|nr\\.?|nº|n°|building|bldg\\.?)\\s*\\d",
  "\\+?\\(?\\d[\\d\\s().-]{6,}\\d",
  "\\d{1,5}[a-z]?(?:[-–/]\\d{1,5}[a-z]?)?,?\\s+\\p{L}",
  "[\\p{Lu}][\\p{L}'’.&-]*(?:\\s+[\\p{L}][\\p{L}'’.&-]*){0,4},\\s*(?:(?:unit|suite|no\\.?)\\s*)?\\d",
  "[\\p{Lu}][\\p{L}'’.-]*(?:\\s+(?!(?:at|in|on|by|near|of|for|and|our|to|from|with|we|is|are)(?![\\p{L}]))[\\p{L}][\\p{L}'’.-]*){0,3}\\s+\\d{1,5}[a-z]?(?![\\p{L}\\d])"
].join("|")})`;
const OLD_AHEAD = `(?=${ARTICLE}${OLD_START})`;
const OLD_AT_START = new RegExp(`^\\s*${ARTICLE}${OLD_START}`, "iu");
const OLD_ANYWHERE = new RegExp(`(?:^|[\\s,(:])${OLD_START}`, "iu");

const PAST_LOCATION = wordsPattern([
  "formerly",
  "previously",
  "previous (?:address|number|phone number|location|premises)",
  "(?:our |the )?old (?:address|number|phone number|phone|location|premises|office|shop|site)",
  "no longer (?:in use|used|valid|active|works?|working|at|located|based|trading|open|available|in service|reachable)",
  "used to be",
  "we left",
  "have left",
  "dejamos",
  "abbiamo lasciato",
  "avons quitté",
  "(?:goodbye|farewell)(?: to)?\\s+(?=\\d)",
  "was\\s*:\\s*(?=\\d)",
  "früher",
  "vorher",
  "zuvor",
  "ehemalige[nrs]? (?:adresse|standort|sitz|nummer|telefonnummer|geschäftsräume)",
  "bisherig\\p{L}*",
  "alten? (?:adresse|nummer|telefonnummer|standort)",
  "nicht mehr (?:gültig|erreichbar|aktiv)",
  "sind nicht mehr",
  "anciennement",
  "ancienne adresse",
  "ancien (?:numéro|local|site)",
  "ne sommes plus",
  "adieu",
  "anteriormente",
  "antes (?:en|estábamos)",
  "antigu[oa] (?:dirección|local|número)",
  "voorheen",
  "adres was",
  "oude? (?:adres|nummer|locatie)",
  "precedente (?:sede|indirizzo)",
  "vecchi[oa] (?:sede|indirizzo|numero)"
]);

const MOVE_NOTICE = wordsPattern([
  `(?:we|we've|we have|we are|we're|we had|has|have|had|has been|have been|is now|are now|have you)\\s+(?:(?:now|recently|just|finally|officially|successfully|soon|\\p{L}+ly)\\s+)?(?:moved|relocated|moving|relocating)(?:\\s+(?:soon|officially|recently|again))?(?=\\s*(?:[.!?:,;)]|$|(?:from|to|out|in|into|premises|offices?|shops?|location|address|across|round|around|over the road|on\\s+(?:\\d|${MONTH_NAMES}|the\\s+\\d))(?![\\p{L}])))`,
  `(?:is|are)\\s+(?:now\\s+)?(?:moving|relocating)(?=\\s*(?:[.!]|$|(?:from|to)\\s+${OLD_AHEAD}))`,
  "(?:we|we're|we are) on the move(?=\\s*(?:[.!]|$))",
  "did\\s+(?:you|we|[\\p{L}&'’ ]{1,40}?)\\s+(?:move|relocate)(?=\\s*\\?)",
  "(?:our |the )?(?:phone |telephone )?number (?:has|have) changed",
  "(?:our |the )?address (?:has|have) changed",
  "we(?:'ve| have) changed (?:our )?(?:address|number|phone number|premises)",
  "(?:relocation|moving) notice",
  `(?:moved|relocated)\\s+from\\s+${OLD_AHEAD}`,
  `we were (?:based )?(?:at|in)\\s+${OLD_AHEAD}`,
  "umgezogen",
  "(?:wir )?ziehen (?:bald )?um",
  "neuer? (?:adresse|standort)",
  "déménag(?:é|ée|és|ées|eons|eront|era|e)",
  "nouvelle adresse",
  "nos (?:hemos )?(?:mudado|trasladado)",
  "nos (?:mudamos|trasladamos)",
  "nueva dirección",
  "verhuisd",
  "verhuizen",
  "nieuw adres",
  "trasferit[aie]",
  "ci trasferiamo",
  "ci siamo spostati",
  "nuova sede",
  "nuovo indirizzo"
]);
const NOTICE_LABEL =
  /^\s*(?:please note:?\s+)?(?:(?:our|the)\s+)?(?:new\s+(?:premises|address|location|phone number|telephone number|number)|change of (?:address|number)|moved)(?=\s*[!.:]|\s*$|\s+is(?![\p{L}]))/iu;

const FROM_CUES = "from|von|vom|du|de|des|desde|van|vanaf|da|dal|dalla|dallo";
const TO_CUES = "to|nach|in die|zur|zum|au|aux|à|a|al|alla|hasta|naar";
const FROM_OLD = new RegExp(
  `(?<![\\p{L}])(?:${FROM_CUES})\\s+${OLD_AHEAD}[^]*?(?=(?<![\\p{L}])(?:${TO_CUES})(?![\\p{L}])|$)`,
  "giu"
);
const INSTEAD_OF = new RegExp(
  `(?<![\\p{L}])(?:instead of|rather than|anstatt|statt|au lieu de|en lugar de|en vez de|invece di|in plaats van)\\s+(?:(?:in|im|am|an|bei|du|de|en|op)\\s+)?${OLD_AHEAD}`,
  "iu"
);
const NOW_IS =
  /(?<![\p{L}])(?:is|are) now(?![\p{L}])|\u2192|->|(?<![\p{L}])(?:is nu|ist jetzt|ist nun|est désormais|est maintenant|ahora es|ahora está en|ora è)(?![\p{L}])/iu;
const WERE_AT = new RegExp(`(?<![\\p{L}])we were (?:based )?(?:at|in)\\s+${OLD_AHEAD}[^)]*`, "giu");
const CLAUSE_BREAK = /[,;:()\u2013\u2014]|\s-\s/gu;
const SENTENCE_BREAK = /(?<=[.!?])(?<!(?:^|[\s(])(?:no|st|nr|ste|apt|bldg|tel|tél|\d{1,2})\.)\s+/iu;
const NOTICE_BLOCKS = 6;

const napKind = (text, atStart = false) => {
  const value = String(text).trim();
  if (/^\+?\(?\d[\d\s().-]{6,}\d[.,]?$/u.test(value)) return "phone";
  return (atStart ? OLD_AT_START : OLD_ANYWHERE).test(value) ? "address" : "";
};

function pastClauses(sentence) {
  const parts = [];
  let last = 0;
  for (const match of sentence.matchAll(new RegExp(PAST_LOCATION.source, "giu"))) {
    if (match.index < last) continue;
    let from = 0;
    let to = sentence.length;
    let end = match.index + match[0].length;
    const colon = /^\s*[:\t]/u.exec(sentence.slice(end));
    if (colon || /:\s*$/u.test(match[0])) end += colon ? colon[0].length : 0;
    for (const edge of sentence.matchAll(CLAUSE_BREAK)) {
      if (edge.index + edge[0].length <= match.index) from = edge.index + edge[0].length;
      else if (edge.index >= end) {
        to = edge.index;
        break;
      }
    }
    from = Math.max(from, last);
    parts.push([from, to]);
    last = to;
  }
  return parts;
}

function bodyBlocks(rendered) {
  const text = String(rendered.bodyText || rendered.bodySample || "");
  const blocks = [];
  let from = 0;
  for (const at of rendered.bodyText ? rendered.bodyBreaks || [] : []) {
    if (at <= from || at >= text.length) continue;
    blocks.push(text.slice(from, at));
    from = at;
  }
  return [...blocks, text.slice(from)];
}

function currentText(page = {}, input = {}) {
  const rendered = page.rendered || {};
  const kept = [];
  const dropped = [];
  const headings = new Map();
  for (const heading of [
    ...(rendered.h1s || []).map((text) => ({ text, level: "h1" })),
    ...(rendered.headings || [])
  ]) {
    const key = normalizeSearchText(heading.text);
    const level = Number(String(heading.level || "").replace(/\D/g, "")) || 6;
    if (key) headings.set(key, Math.min(level, headings.get(key) || 9));
  }
  const namesBusiness = (text) => {
    const value = normalizeSearchText(text);
    return Boolean(
      (input.address && addressAppearsInText(value, input.address)) ||
      (input.phone && phoneAppearsInText(value, input.phone))
    );
  };
  const drop = (old) => {
    if (namesBusiness(old)) return old;
    dropped.push(old);
    return " ";
  };
  const nowIs = (sentence) => {
    const cue = NOW_IS.exec(sentence);
    if (!cue) return sentence;
    const before = sentence.slice(0, cue.index);
    const after = sentence.slice(cue.index + cue[0].length);
    const kind = napKind(before);
    if (!kind || kind !== napKind(after.split(/[,;(]|\s-\s/u)[0], true) || namesBusiness(before)) return sentence;
    dropped.push(before);
    return ` ${after}`;
  };
  const readBlock = (block, notice) => {
    for (const sentence of String(block).split(SENTENCE_BREAK)) {
      let rest = "";
      let at = 0;
      for (const [from, to] of pastClauses(sentence)) {
        rest += `${sentence.slice(at, from)} `;
        dropped.push(sentence.slice(from, to));
        at = to;
      }
      rest += sentence.slice(at);
      const instead = rest.match(INSTEAD_OF);
      if (instead) {
        dropped.push(rest.slice(instead.index));
        rest = rest.slice(0, instead.index);
      }
      if (notice) rest = nowIs(rest.replace(FROM_OLD, drop).replace(WERE_AT, drop));
      kept.push(rest);
    }
  };
  for (const block of [
    rendered.title,
    rendered.description,
    ...(rendered.h1s || []),
    ...(rendered.headings || []).map((heading) => heading.text),
    ...(rendered.links || []).map((link) => link.text)
  ].filter(Boolean))
    readBlock(block, false);
  let notice = 0;
  let noticeLevel = 0;
  for (const block of bodyBlocks(rendered).filter(Boolean)) {
    const level = headings.get(normalizeSearchText(block));
    if (MOVE_NOTICE.test(block) || NOTICE_LABEL.test(block)) {
      notice = NOTICE_BLOCKS;
      noticeLevel = level || 7;
    } else if (level && level <= noticeLevel) notice = 0;
    readBlock(block, notice > 0);
    notice = Math.max(0, notice - 1);
  }
  return { kept: normalizeSearchText(kept.join(" ")), dropped: normalizeSearchText(dropped.join(" ")) };
}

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

function citationProof(row, source, mismatches) {
  if (!source.ok) return `${row.sourceUrl} returned ${source.status || source.error || "no response"}.`;
  if (mismatches.length) return `${row.sourceUrl} returned ${source.status}, but missing ${mismatches.join(", ")}.`;
  return `${row.sourceUrl} returned ${source.status} and included the supplied NAP fields.`;
}

function parseKeywordInput(input = "") {
  if (Array.isArray(input)) return uniqueClean(input.map((item) => cleanText(item, 120)).filter(Boolean));
  return uniqueClean(
    String(input || "")
      .split(/[\n,]+/)
      .map((item) => cleanText(item, 120))
      .filter(Boolean)
  );
}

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
    }, {});
  });
}

function normalizeHeader(value = "") {
  const key = String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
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
