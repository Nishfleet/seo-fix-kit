/** @typedef {import("./audit/types").AuditPage} AuditPage */
/** @typedef {ReturnType<typeof findPersonalData>} PersonalData */
/** @typedef {{ url: string, dataFile?: boolean, facts?: PersonalData | null }} DocumentFacts */

import { forCount } from "./for-count.js";

export const LIST_THRESHOLD = 10;
export const DATA_FILE_PATTERN = /\.(csv|tsv|xlsx|xls)$/i;
export const MAX_DOCUMENT_PROBES = 6;
export const MAX_DOCUMENT_BYTES = 3_000_000;

const EMAIL = /\b[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.)+[A-Za-z]{2,24}\b/g;
const PHONE = /(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}[\s.-]\d{2,4}[\s.-]?\d{2,4}(?:[\s.-]\d{2,4})?/g;
const ASSET_EMAIL = /\.(png|jpe?g|gif|webp|svg|avif|css|js)$/i;

/** @param {string} digits */
function luhn(digits) {
  let sum = 0;
  for (let i = 0; i < digits.length; i += 1) {
    let value = Number(digits[digits.length - 1 - i]);
    if (i % 2) value = value * 2 > 9 ? value * 2 - 9 : value * 2;
    sum += value;
  }
  return sum % 10 === 0;
}

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
  [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
  [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
  [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
  [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
  [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
  [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
  [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]
];

/** @param {string} digits */
function verhoeff(digits) {
  let check = 0;
  [...digits].reverse().forEach((digit, index) => {
    check = VERHOEFF_D[check][VERHOEFF_P[index % 8][Number(digit)]];
  });
  return check === 0;
}

/** @param {string} digits */
function cpfValid(digits) {
  if (/^(\d)\1{10}$/.test(digits)) return false;
  /** @param {number} length */
  const check = (length) => {
    let sum = 0;
    for (let i = 0; i < length; i += 1) sum += Number(digits[i]) * (length + 1 - i);
    const rest = (sum * 10) % 11;
    return (rest === 10 ? 0 : rest) === Number(digits[length]);
  };
  return check(9) && check(10);
}

/** @param {string} value */
function dniValid(value) {
  const letters = "TRWAGMYFPDXBNJZSQVHLCKE";
  const body = value.slice(0, -1).replace(/^X/, "0").replace(/^Y/, "1").replace(/^Z/, "2");
  return letters[Number(body) % 23] === value.slice(-1);
}

/** @param {string} text @param {number} index @param {RegExp} pattern @param {number} [span] */
const near = (text, index, pattern, span = 80) => pattern.test(text.slice(Math.max(0, index - span), index + span));

/** @type {{ kind: string, label: string, pattern: RegExp, context?: RegExp, valid?: (value: string) => boolean }[]} */
export const ID_RULES = [
  {
    kind: "us-ssn",
    label: "US Social Security numbers",
    pattern: /\b(?!000|666|9\d\d)\d{3}-(?!00)\d{2}-(?!0000)\d{4}\b/g,
    context: /\bssn\b|social security/i
  },
  {
    kind: "uk-nino",
    label: "UK National Insurance numbers",
    pattern: /\b(?!BG|GB|NK|KN|TN|NT|ZZ)[A-CEGHJ-PR-TW-Z][A-CEGHJ-NPR-TW-Z] ?\d{2} ?\d{2} ?\d{2} ?[A-D]\b/g
  },
  {
    kind: "ca-sin",
    label: "Canadian Social Insurance numbers",
    pattern: /\b\d{3}[ -]\d{3}[ -]\d{3}\b/g,
    context: /\bsin\b|social insurance|nas\b|assurance sociale/i,
    valid: (value) => luhn(value.replace(/\D/g, ""))
  },
  {
    kind: "in-aadhaar",
    label: "Aadhaar numbers",
    pattern: /\b[2-9]\d{3} \d{4} \d{4}\b/g,
    valid: (value) => verhoeff(value.replace(/\D/g, ""))
  },
  {
    kind: "in-pan",
    label: "Indian PAN tax numbers",
    pattern: /\b[A-Z]{3}[ABCFGHLJPT][A-Z]\d{4}[A-Z]\b/g,
    context: /\bpan\b|permanent account/i
  },
  {
    kind: "br-cpf",
    label: "Brazilian CPF numbers",
    pattern: /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g,
    valid: (value) => cpfValid(value.replace(/\D/g, ""))
  },
  {
    kind: "es-dni",
    label: "Spanish DNI/NIE numbers",
    pattern: /\b[XYZ]?\d{7,8}-?[A-Z]\b/g,
    context: /\b(dni|nie|nif)\b/i,
    valid: (value) => dniValid(value.replace("-", ""))
  }
];

/** @param {unknown} [email] */
export function redactEmail(email = "") {
  const [user, domain = ""] = String(email).split("@");
  const parts = domain.split(".");
  const tld = parts.pop() || "";
  return `${user.slice(0, 1)}•••@${(parts[0] || "").slice(0, 1)}•••.${tld}`;
}

/** @param {unknown} [value] */
export function redactNumber(value = "") {
  const text = String(value);
  let keep = 2;
  return [...text]
    .reverse()
    .map((char) => {
      if (!/[A-Za-z0-9]/.test(char)) return char;
      if (keep > 0) {
        keep -= 1;
        return char;
      }
      return "•";
    })
    .reverse()
    .join("");
}

/** @param {string} text */
function phoneCandidates(text) {
  /** @type {Set<string>} */
  const found = new Set();
  for (const match of text.matchAll(PHONE)) {
    const raw = match[0].trim();
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) continue;
    if (/^(19|20)\d{2}[\s.-]\d{1,2}[\s.-]\d{1,2}$/.test(raw) || /^\d{1,2}[\s.-]\d{1,2}[\s.-](19|20)\d{2}$/.test(raw))
      continue;
    if (/^(\d)\1+$/.test(digits)) continue;
    if (/^\d{3}-\d{2}-\d{4}$|^\d{3}\.\d{3}\.\d{3}-\d{2}$|^\d{4} \d{4} \d{4}$|^\d{3} \d{3} \d{3}$/.test(raw)) continue;
    found.add(digits);
  }
  return found;
}

/** @param {unknown} [text] @param {{ links?: unknown[] }} [options] */
export function findPersonalData(text = "", { links = [] } = {}) {
  const body = String(text || "").slice(0, 3_000_000);
  /** @type {Set<string>} */
  const emails = new Set();
  for (const match of body.matchAll(EMAIL)) {
    const email = match[0].toLowerCase();
    if (!ASSET_EMAIL.test(email) && !/@(example|sentry|domain|email)\./.test(email)) emails.add(email);
  }
  const phones = phoneCandidates(body);
  for (const href of links) {
    const value = String(href || "");
    if (/^mailto:/i.test(value)) {
      const email = decodeURIComponent(value.slice(7).split("?")[0]).toLowerCase();
      if (email.includes("@")) emails.add(email);
    } else if (/^tel:/i.test(value)) {
      const digits = value.replace(/\D/g, "");
      if (digits.length >= 9 && digits.length <= 15) phones.add(digits);
    }
  }
  /** @type {{ kind: string, label: string, count: number, samples: string[] }[]} */
  const ids = [];
  for (const rule of ID_RULES) {
    /** @type {Set<string>} */
    const values = new Set();
    for (const match of body.matchAll(rule.pattern)) {
      if (rule.context && !near(body, match.index, rule.context)) continue;
      if (rule.valid && !rule.valid(match[0])) continue;
      values.add(match[0]);
    }
    if (values.size)
      ids.push({
        kind: rule.kind,
        label: rule.label,
        count: values.size,
        samples: [...values].slice(0, 2).map(redactNumber)
      });
  }
  return {
    emails: emails.size,
    emailSamples: [...emails].slice(0, 3).map(redactEmail),
    phones: phones.size,
    phoneSamples: [...phones].slice(0, 3).map((digits) => redactNumber(digits)),
    ids
  };
}

/** @param {PersonalData | null | undefined} facts @param {number} [threshold] */
export function hasPersonalData(facts, threshold = LIST_THRESHOLD) {
  return Boolean(facts && (facts.emails >= threshold || facts.phones >= threshold || facts.ids?.length));
}

/** @param {Uint8Array<ArrayBuffer>} bytes */
const latin1 = (bytes) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return text;
};

/** @param {Uint8Array<ArrayBuffer>} bytes @param {"deflate" | "deflate-raw"} format */
async function inflate(bytes, format) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  const reader = stream.getReader();
  /** @type {Uint8Array[]} */
  const chunks = [];
  let size = 0;
  try {
    while (size < MAX_DOCUMENT_BYTES * 4) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
  } catch {
    if (!chunks.length) return null;
  } finally {
    reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk.subarray(0, size - offset), offset);
    offset += chunk.length;
  }
  return out;
}

/** @param {string} content */
function pdfStrings(content) {
  /** @type {string[]} */
  const parts = [];
  for (const match of content.matchAll(/\[((?:\\.|[^\]\\])*)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|")/g)) {
    const chunk =
      match[1] !== undefined ? [...match[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map((m) => m[1]).join("") : match[2];
    parts.push(chunk.replace(/\\([()\\])/g, "$1").replace(/\\n/g, " "));
  }
  return parts.join(" ");
}

/** @param {Uint8Array<ArrayBuffer>} bytes */
export async function pdfText(bytes) {
  const raw = latin1(bytes);
  const texts = [pdfStrings(raw)];
  const streams = /<<((?:(?!>>)[\s\S]){0,600})>>\s*stream\r?\n/g;
  let match;
  let count = 0;
  while ((match = streams.exec(raw)) && count < 400) {
    count += 1;
    if (!/\/FlateDecode/.test(match[1]) || /\/Subtype\s*\/Image|\/Length1/.test(match[1])) continue;
    const start = match.index + match[0].length;
    const end = raw.indexOf("endstream", start);
    if (end < 0) break;
    const inflated = await inflate(bytes.subarray(start, end), "deflate");
    if (inflated) texts.push(pdfStrings(latin1(inflated)));
  }
  return texts.join(" ");
}

/** @param {Uint8Array<ArrayBuffer>} bytes */
export async function xlsxText(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 66_000); i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return "";
  const entries = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();
  /** @type {string[]} */
  const texts = [];
  for (let n = 0; n < entries && offset + 46 <= bytes.length; n += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) break;
    const method = view.getUint16(offset + 10, true);
    const compressed = view.getUint32(offset + 20, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    offset += 46 + nameLength + extraLength + commentLength;
    if (!/^xl\/(sharedStrings|worksheets\/sheet\d+)\.xml$/.test(name) || local + 30 > bytes.length) continue;
    const dataStart = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(dataStart, dataStart + compressed);
    const xml = method === 8 ? await inflate(data, "deflate-raw") : method === 0 ? data : null;
    if (xml) texts.push(decoder.decode(xml).replace(/<[^>]+>/g, " "));
    if (texts.join("").length > MAX_DOCUMENT_BYTES) break;
  }
  return texts.join(" ");
}

/** @param {string} url @param {Uint8Array<ArrayBuffer>} bytes */
export async function documentText(url, bytes) {
  const path = (() => {
    try {
      return new URL(url).pathname.toLowerCase();
    } catch {
      return "";
    }
  })();
  if (path.endsWith(".pdf")) return pdfText(bytes);
  if (path.endsWith(".xlsx")) return xlsxText(bytes);
  if (path.endsWith(".xls")) {
    const raw = latin1(bytes);
    return `${raw} ${new TextDecoder("utf-16le").decode(bytes)}`;
  }
  return new TextDecoder().decode(bytes);
}

/** @param {AuditPage[]} [pages] */
export function dataFileTargets(pages = []) {
  /** @type {Set<string>} */
  const urls = new Set();
  for (const page of pages)
    for (const link of page.static?.internalLinks || []) {
      try {
        if (DATA_FILE_PATTERN.test(new URL(link.href).pathname)) urls.add(link.href.split("#")[0]);
      } catch {
        continue;
      }
      if (urls.size >= MAX_DOCUMENT_PROBES) return [...urls];
    }
  return [...urls];
}

/** @param {string | undefined} url */
const pathOf = (url) => {
  try {
    const parsed = new URL(String(url));
    return parsed.pathname + parsed.search;
  } catch {
    return url;
  }
};

/** @param {PersonalData} facts @param {number} [threshold] */
function describe(facts, threshold = LIST_THRESHOLD) {
  /** @type {string[]} */
  const parts = [];
  if (facts.emails >= threshold)
    parts.push(
      `${facts.emails} email ${forCount(facts.emails, "address", "addresses")} (e.g. ${facts.emailSamples.join(", ")})`
    );
  if (facts.phones >= threshold)
    parts.push(
      `${facts.phones} phone ${forCount(facts.phones, "number", "numbers")} (e.g. ${facts.phoneSamples.join(", ")})`
    );
  for (const id of facts.ids || []) parts.push(`${id.count} ${id.label} (e.g. ${id.samples.join(", ")})`);
  return parts.join(", ");
}

/** @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {Record<string, unknown>} [extra] */
const finding = (severity, title, why, evidence, fix, extra = {}) => ({
  type: "issue",
  severity,
  title,
  why,
  evidence,
  fix,
  workType: "content",
  effort: "15-30 min",
  ...extra
});

/** @param {{ pages?: AuditPage[], documents?: DocumentFacts[] }} [input] */
export function personalDataFindings({ pages = [], documents = [] } = {}) {
  /** @type {import("./audit/types").AuditFinding[]} */
  const findings = [];
  const withIds = /** @type {{ url: string | undefined, facts: PersonalData }[]} */ ([
    ...pages
      .filter((page) => page.personalData?.ids?.length)
      .map((page) => ({ url: page.finalUrl || page.url, facts: page.personalData })),
    ...documents.filter((doc) => doc.facts?.ids?.length)
  ]);
  if (withIds.length) {
    findings.push(
      finding(
        "critical",
        "National ID or tax numbers are published on the site",
        "ID and tax numbers are enough to open accounts or file returns in someone's name. Publishing them breaks GDPR and most national data laws, and regulators treat it as a reportable breach.",
        withIds
          .slice(0, 5)
          .map(
            (item) =>
              `${pathOf(item.url)}: ${item.facts.ids.map((id) => `${id.count} ${id.label} (e.g. ${id.samples.join(", ")})`).join(", ")}`
          )
          .join("; ") + ".",
        "Take the page or file down now, remove the numbers, ask Google to drop the cached copy with the Removals tool, and check with your data protection lead whether you must report it.",
        { acceptance: "No page or file on the site shows a national ID or tax number.", effort: "30-60 min" }
      )
    );
  }
  const lists = /** @type {(AuditPage & { personalData: PersonalData })[]} */ (
    pages.filter(
      (page) =>
        page.personalData && (page.personalData.emails >= LIST_THRESHOLD || page.personalData.phones >= LIST_THRESHOLD)
    )
  );
  if (lists.length) {
    findings.push(
      finding(
        "notice",
        "Pages list many email addresses or phone numbers",
        "Long lists of personal contact details get harvested by spam and phishing bots, and under GDPR you need a reason to publish each one. Staff directories are fine when people agreed; customer, member or applicant lists are not.",
        lists
          .slice(0, 5)
          .map((page) => `${pathOf(page.finalUrl || page.url)}: ${describe({ ...page.personalData, ids: [] })}`)
          .join("; ") + ".",
        "Check each list is meant to be public. Replace personal addresses with a contact form or a shared role address, and put member or customer lists behind a login.",
        { acceptance: "Every published list of people's contact details is intentional and agreed." }
      )
    );
  }
  const files = /** @type {(DocumentFacts & { facts: PersonalData })[]} */ (
    documents.filter((doc) => doc.dataFile && hasPersonalData(doc.facts, 3))
  );
  if (files.length) {
    findings.push(
      finding(
        "warning",
        "Public spreadsheets contain personal data",
        "CSV and Excel files linked from the site often are exports of customer, member or order data. Anyone, and every search engine, can download them.",
        files
          .slice(0, 5)
          .map((doc) => `${pathOf(doc.url)}: ${describe(doc.facts, 3)}`)
          .join("; ") + ".",
        "Remove the files or move them behind a login, delete them from any CDN cache, and add Disallow rules only after removal (robots.txt alone does not hide them).",
        {
          acceptance: "No public CSV or Excel file holds email addresses, phone numbers or ID numbers.",
          effort: "30-60 min"
        }
      )
    );
  }
  const pdfs = /** @type {(DocumentFacts & { facts: PersonalData })[]} */ (
    documents.filter(
      (doc) =>
        !doc.dataFile && (Number(doc.facts?.emails) >= LIST_THRESHOLD || Number(doc.facts?.phones) >= LIST_THRESHOLD)
    )
  );
  if (pdfs.length) {
    findings.push(
      finding(
        "notice",
        "Public PDFs list many email addresses or phone numbers",
        "PDFs are indexed and cached like pages, so a member list, attendee list or old directory in a PDF stays findable long after you forget it.",
        pdfs
          .slice(0, 5)
          .map((doc) => `${pathOf(doc.url)}: ${describe({ ...doc.facts, ids: [] })}`)
          .join("; ") + ".",
        "Check each PDF is meant to be public, remove or redact personal details, and replace the file at the same URL.",
        { acceptance: "Every PDF listing people's contact details is intentional." }
      )
    );
  }
  return findings;
}
