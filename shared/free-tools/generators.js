import { robotsRuleMatches } from "../robots-match.js";
import { words } from "../words.js";

export { words };

/** @typedef {Record<string, unknown>} ToolValues */
/** @typedef {{ level: "warn" | "error" | "info", text: string, field?: string, refused?: boolean }} ToolNote */
/** @typedef {(text: string, font?: string) => number} TextMeasure */
/** @typedef {{ type: string, path: string }} RobotsRule */
/** @typedef {{ agents: string[], rules: RobotsRule[] }} RobotsGroup */

const AVERAGE_WPM_READING = 238;
const AVERAGE_WPM_SPEAKING = 150;

export const SERP_LIMITS = {
  titlePx: 600,
  descriptionPxDesktop: 920,
  descriptionPxMobile: 680,
  titleFont: "20px Arial",
  descriptionFont: "14px Arial"
};

/** @type {[number, string][]} */
const ARIAL_WIDTHS = [
  [0.278, " !,./:;[\\]Ift"],
  [0.355, '"'],
  [0.556, "#$?_Labdeghnopqu"],
  [0.889, "%"],
  [0.667, "&ABEKPSVXY"],
  [0.191, "'"],
  [0.333, "()-`r"],
  [0.389, "*"],
  [0.584, "+<=>~"],
  [1.015, "@"],
  [0.469, "^"],
  [0.334, "{}"],
  [0.26, "|"],
  [0.722, "CDHNRUw"],
  [0.611, "FTZ"],
  [0.778, "GOQ"],
  [0.5, "Jcksvxyz"],
  [0.833, "Mm"],
  [0.944, "W"],
  [0.222, "ijl"]
];

const FULL_WIDTH =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}/u;

/** @param {string} char */
function charWidth(char) {
  if (/\d/.test(char)) return 0.556;
  if (FULL_WIDTH.test(char)) return 1;
  if (/[\p{Mn}\p{Cf}]/u.test(char)) return 0;
  return ARIAL_WIDTHS.find(([, chars]) => chars.includes(char))?.[0] ?? 0.6;
}

/** @param {string} value */
const charCount = (value) => [...value].length;

/** @param {string} text @param {string} [font] */
export function estimateTextWidth(text, font = SERP_LIMITS.titleFont) {
  const size = Number.parseFloat(font) || 16;
  let width = 0;
  for (const char of String(text)) width += charWidth(char) * size;
  return Math.round(width);
}

/** @param {string} text @param {number} maxPx @param {string} [font] @param {TextMeasure} [measure] */
export function truncateToWidth(text, maxPx, font, measure = estimateTextWidth) {
  const value = String(text).trim();
  if (measure(value, font) <= maxPx) return { text: value, truncated: false };
  const words = value.split(/\s+/);
  let fitted = "";
  for (const word of words) {
    const next = fitted ? `${fitted} ${word}` : word;
    if (measure(`${next} ...`, font) > maxPx) {
      if (measure(fitted, font) > maxPx * 0.6) break;
      const chars = [...next];
      let low = 0;
      let high = chars.length;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (measure(`${chars.slice(0, middle).join("")}...`, font) <= maxPx) low = middle;
        else high = middle - 1;
      }
      return { text: `${chars.slice(0, low).join("").trimEnd()}...`, truncated: true };
    }
    fitted = next;
  }
  return { text: `${fitted} ...`, truncated: true };
}

/** @param {unknown} value */
const clean = (value) =>
  String(value ?? "")
    .replace(UNSEEN, "")
    .trim();

const BULLET = /^(?:(?:[-*+•◦▪‣·–—]|\[[ x]?\]|#+)\s+)+/i;
const MARKER = /^(?:(?:[-*+•◦▪‣·–—]|\[[ x]?\]|\(?\d{1,3}[.)])\s+)+/i;
const QUOTED_ROW = /^"(?:[^"]|"")*"(\s*,\s*"(?:[^"]|"")*")*\s*,?$/;

/** @param {string} text @param {string} to */
const unlink = (text, to) => text.replace(/!?\[([^\]]*)\]\(\s*<?([^()\s]*)>?\s*\)/g, to);

/** @param {string} text */
const unwrap = (text) => text.replace(/[\s,;]+$/, "").replace(/^(["'`“‘])(.*)["'`”’]$/, "$2");

const WRAPPED = /^(\*\*\*|\*\*|___|__|_|`|\*(?=[\p{L}\p{N}]))((?:(?!\1(?![\p{L}\p{N}])).)+)\1(?=[,;]*$)/u;
const CSV_CELL = /( *"(?:[^"]|"")*" *|[^,]*)(?:,|$)/g;
const COLUMN =
  /^((old|new|from|to|source|target|destination|redirect|page|profile|sitemap|language|status|link(ing)?|crawler|bot|user|agent|url|address|path|code|name|title|lang|locale|hreflang|note|description|domain|question|answer|last|mod(ified)?|(dis)?allow)s?[ _-]?)+$/i;
const NAME_THEN_URL = /^(?![*_`]*https?:)((?:"[^"]*"|[^,|"])+),(?=[*_`"]*https?:)/i;

/** @param {string} cell */
function plain(cell) {
  const marker = MARKER.exec(cell)?.[0] ?? "";
  return marker + cell.slice(marker.length).replace(WRAPPED, "$2").replace(WRAPPED, "$2");
}

/** @param {string} cell */
const unquote = (cell) => cell.trim().replace(/^"(.*)"$/, (_, text) => text.replace(/""/g, '"'));

/** @param {string} line @param {number} [columns] */
const csvCells = (line, columns) =>
  [...line.matchAll(CSV_CELL)]
    .slice(0, columns)
    .map((match, i) => unquote(i + 1 === columns ? line.slice(match.index) : match[1]));

/** @param {string[]} cells */
const barred = (cells) =>
  cells
    .map((cell) => cell.trim())
    .filter(Boolean)
    .join(" | ");

/** @param {string} line */
const barredPair = (line) =>
  NAME_THEN_URL.test(line)
    ? line
        .replace(NAME_THEN_URL, "$1 | ")
        .split(" | ")
        .map((cell) => plain(unquote(cell)))
        .join(" | ")
    : line;

/** @typedef {{ names: RegExp, ok: (value: string) => unknown, optional?: boolean, loose?: boolean, anyText?: boolean, prefer?: RegExp[], expect?: string, heading?: RegExp, guard?: (value: string) => string }} Column */

const VALUE_CELL =
  /^([\d\s.,:%+$€£-]*|\d{4}-\d\d-\d\d\S*|true|false|yes|no|ok|(non-)?indexable|always|hourly|daily|weekly|monthly|yearly|never)$/i;
const PATH_LIKE = /^\/|\/\//;

/** @param {string} value */
const isText = (value) => !VALUE_CELL.test(value) && !PATH_LIKE.test(value);
/** @param {string} value */
const isPath = (value) => /^(\/|https?:)/i.test(value);
/** @param {string} value */
const isHost = (value) => isAbsoluteUrl(value) || domainEntry(value.replace(/^domain:/i, ""));

/** @param {RegExp} names @param {(value: string) => unknown} ok @param {Partial<Column>} [more] @returns {Column} */
const column = (names, ok, more) => ({ names, ok, ...more });
const ADDRESS_NAMES =
  /^((top|referring|linking|source|final|landing|profile|sitemap|page|social|web) )*(urls?|address(es)?|loc|links?|pages?|domains?|sites?|hrefs?|profiles?|websites?)$/i;
const PLAIN_ADDRESS = /^(urls?|address(es)?|loc)$/i;
const ADDRESS = column(ADDRESS_NAMES, isAbsoluteUrl, { prefer: [PLAIN_ADDRESS], expect: "URL" });
const ADDRESSES = [ADDRESS];
const DISAVOWED = [column(ADDRESS_NAMES, isHost, { prefer: [/referring|linking|source/i], expect: "URL or Domain" })];
const PATHS = [
  column(/^((url|page) )?(paths?|urls?|address(es)?|pages?|folders?|director(y|ies)|(dis)?allow(ed)?)$/i, isPath, {
    expect: "Path"
  })
];
const CRAWLERS = [
  column(
    /^(user[ _-]?agent|agent|(ro)?bot|crawler|name)s?( name)?$/i,
    (value) => /^\S*(bot|spider|crawl|gpt|agent|-user|-extended)\S*$/i.test(value),
    {
      anyText: true,
      expect: "User-agent",
      heading: /(\b(bots|crawlers|user[ _-]?agents|block(ed)?|names?)\b|:$)(?!\s*\S)/i
    }
  )
];

/** @param {string} value */
function homeGuard(value) {
  if (!isAbsoluteUrl(value)) return "";
  const { pathname, search } = new URL(value);
  return pathname === "/" && !search
    ? `"${value}" would redirect your home page, so it was left out. Write / if you mean that.`
    : "";
}

/** @param {string} value */
function isStatus(value) {
  return /^3\d\d$/.test(value);
}

const REDIRECT_COLUMNS = [
  column(
    /^((old|from|source|original|broken) ?)?(url|path|address|page|link|slug)( 1)?$|^(old|from|source|broken|redirect(ed)? from)$/i,
    isPath,
    {
      prefer: [/^(old|from|original|broken|redirect)/i, /^(url|path|address|page|link|slug)$/i, /^(?!source)/i],
      expect: "Old URL and New URL",
      guard: homeGuard
    }
  ),
  column(
    /^(new|to|target|destination|replacement|redirect(ed)?|final)( to)?( ?(url|uri|path|address|page|link|slug))?( 1)?$/i,
    isPath,
    { prefer: [/^final/i] }
  ),
  column(/^((http|status|redirect) )?(status|code|type)( code)?( 1)?$/i, isStatus, {
    optional: true
  })
];
const NOT_THE_LINKING_PAGE = /^(address|(redirect(ed)?|final) (url|uri|address))( 1)?$/i;
const LINK_LIST = /^(anchor( text)?|alt( text)?|link (type|position|path|origin)|follow|rel)$/i;
const LANGUAGE_COLUMNS = [
  column(
    /^((html )?hreflang|lang(uage)?|locale)( code)?( 1)?$|^code$/i,
    (value) => HREFLANG_PATTERN.test(normalizeHreflang(value)),
    { expect: "hreflang and URL" }
  ),
  column(new RegExp(`${ADDRESS_NAMES.source}|^(alternate( url)?s?|hreflang (url|href))$`, "i"), isAbsoluteUrl, {
    prefer: [/alternate|href/i, PLAIN_ADDRESS]
  })
];
const NAME_NAMES = /^((page )?(name|title|label|breadcrumb|anchor|heading)|page)( text| 1)?$/i;
const PROSE = { optional: true, loose: true, prefer: [/name|title|label|breadcrumb/i] };
const CRUMB_COLUMNS = [
  column(NAME_NAMES, isText, { loose: true, prefer: PROSE.prefer, expect: "Name and URL" }),
  { ...ADDRESS, optional: true }
];
const LINK_COLUMNS = [
  column(NAME_NAMES, isText, { ...PROSE, expect: "Title and URL" }),
  ADDRESS,
  column(/^((meta )?description|note|desc|summary|about)s?( 1)?$/i, isText, PROSE)
];
const FAQ_COLUMNS = [/^(faq )?questions?( text)?$/i, /^answers?( text)?$/i].map((names) =>
  column(names, Boolean, { loose: true, expect: "Question and Answer" })
);
const LOOKS_LIKE_ADDRESS = /:\/|^\s*[/*]|\s\/|^www\.|[\p{L}\d-]\.[a-z]{2,}(?![a-z])|\/\S*[-_.\d]/iu;

/** @param {string} cell */
const bare = (cell) => unwrap(unlink(plain(cell.trim()).replace(MARKER, ""), "$2"));

/** @param {string} line */
function tableCells(line) {
  const piped = /^\|(.*)\|$/.exec(line);
  return piped ? piped[1].split("|") : QUOTED_ROW.test(line) ? csvCells(line) : line.split("\t").map(unquote);
}

/** @param {string[]} cells @param {number[]} used @param {Column["ok"]} ok */
const firstFit = (cells, used, ok) => cells.findIndex((cell, i) => !used.includes(i) && ok(bare(cell)));

/** @param {string[]} header @param {string[][]} body @param {Column[]} columns */
function pickColumns(header, body, columns) {
  /** @type {number[]} */
  const used = [];
  return columns.map(({ names, ok, optional, prefer = [] }) => {
    const rank = (/** @type {number} */ i) => {
      const tier = prefer.findIndex((wanted) => wanted.test(header[i]));
      return tier < 0 ? prefer.length : tier;
    };
    const named = header
      .map((name, i) => (!used.includes(i) && names.test(name) ? i : -1))
      .filter((i) => i >= 0)
      .sort((a, b) => rank(a) - rank(b));
    const holds = (/** @type {number} */ i, /** @type {Column["ok"]} */ test) =>
      body.some((cells) => test(bare(cells[i] ?? "")));
    let at = named.find((i) => holds(i, ok));
    if (at === undefined && !optional) at = named.find((i) => !holds(i, isAbsoluteUrl));
    if (at !== undefined) used.push(at);
    return at ?? -1;
  });
}

/** @param {string} line @param {Column[]} columns @param {boolean} several */
function looseColumns(line, columns, several) {
  if (columns.every(({ loose }) => loose)) return null;
  const piped = /^\||\t|^".*"$/.test(line);
  const cells = piped ? tableCells(line) : csvCells(line);
  /** @type {number[]} */
  const used = [];
  for (const { ok, optional } of columns) {
    const at = firstFit(cells, used, ok);
    if (at >= 0) used.push(at);
    else if (!optional) return null;
  }
  const dropped = cells.map((cell, i) => (!used.includes(i) && cell.trim() ? i : -1)).filter((i) => i >= 0);
  const rest = dropped.map((i) => bare(cells[i]));
  const picked = used.map((at) => cells[at].trim());
  const unclear =
    !piped &&
    !(several && columns[0].anyText) &&
    (picked.some((cell) => cell.includes("?")) ||
      !rest.every((cell) => VALUE_CELL.test(cell) || (/\s/.test(cell) && !PATH_LIKE.test(cell))));
  const second = columns.some(({ ok, loose, optional }) => !loose && !optional && firstFit(rest, [], ok) >= 0);
  return (!rest.length && !piped) || second || unclear ? null : { picked, piped, dropped, rest };
}

/** @param {string} line */
function barredLine(line) {
  const cells = tableCells(line);
  return (/^\|.*\|$/.test(line) || cells.length > 1 ? barred(cells) : line)
    .split("|")
    .map((cell) => cell.replace(cell.trim(), () => plain(cell.trim())))
    .join("|");
}

/** @param {string} line */
const isData = (line) => !/^#(?![\t,|])/.test(line);

/** @param {string} line */
function lineCells(line) {
  const cells = tableCells(line);
  return cells.length > 1 || /^\|.*\|$/.test(line) ? cells : csvCells(line);
}

/** @param {string} line */
const asks = (line) => lineCells(line).some((cell) => ASKS.test(bare(cell)) || ASKED.test(bare(cell)));

/** @param {string} line @param {Column[]} columns */
function holdsValue(line, columns) {
  return lineCells(line).some(
    (cell) =>
      LOOKS_LIKE_ADDRESS.test(bare(cell)) ||
      columns.some(({ ok, loose }) => !loose && ok !== isStatus && ok(bare(cell))) ||
      (columns === PATHS && /^(dis)?allow\b|^\S*[-_]\S*$/i.test(bare(cell)))
  );
}

/** @param {string[]} data @param {Column[]} columns */
function isHeading(data, columns) {
  const [top, ...later] = data;
  const labels = lineCells(top)
    .map((cell) => bare(cell))
    .filter(Boolean);
  if (!later.length || labels.some((name) => columns.some(({ names }) => names.test(name)))) return false;
  if (columns === FAQ_COLUMNS) {
    if (asks(top)) return false;
    return labels.length > 1 ? labels.every((name) => name.length < 40) && later.some(asks) : asks(later[0]);
  }
  const { heading } = columns[0];
  if (labels.length > 1 && !holdsValue(top, columns) && later.every((line) => holdsValue(line, columns))) return true;
  if (heading) return labels.length === 1 && heading.test(top);
  if (columns.some(({ loose, optional }) => loose && !optional)) return false;
  return !holdsValue(top, columns) && later.some((line) => holdsValue(line, columns));
}

/** @param {string} why @param {Column[]} columns @returns {ToolNote} */
const refusal = (why, columns) => ({
  level: "error",
  refused: true,
  text: `Nothing was written, because ${why}. Head the columns ${columns[0].expect}.`
});

/** @param {string[]} data @param {Column[]} columns */
function unheaded(data, columns) {
  const addresses = columns === ADDRESSES || columns === DISAVOWED;
  if (data.length < 2 || !(addresses || columns === LINK_COLUMNS || columns === CRUMB_COLUMNS)) return "";
  const table = data.map((line) =>
    line.includes("|") || (!line.includes("\t") && /,\s/.test(line))
      ? []
      : (line.includes("\t") ? line.split("\t").map(unquote) : csvCells(line)).map(bare)
  );
  if (!table.every((cells) => cells.length > 1)) return "";
  const { ok } = /** @type {Column} every one of these boxes has an address column */ (
    columns.find((c) => c.ok === isAbsoluteUrl || c.ok === isHost)
  );
  if (table.every((cells) => cells.filter((cell) => ok(cell)).length > 1)) return "lines hold several addresses";
  if (addresses) return "";
  const slots = columns.filter((c) => c.ok === isText).length;
  const unclear = table.some((cells) => {
    const at = cells.findIndex((cell) => ok(cell));
    const text = cells.map((cell, i) => (cell && isText(cell) && !ok(cell) ? i : -1)).filter((i) => i >= 0);
    return at >= 0 && (text.length > slots || text.filter((i) => i < at).length > 1);
  });
  return unclear ? "more than one column could be the name" : "";
}

/** @param {string[]} header @param {string[][]} body @param {Column[]} columns */
function tableColumns(header, body, columns) {
  const redirecting = columns === REDIRECT_COLUMNS;
  const addressed = redirecting && header.some((name) => NOT_THE_LINKING_PAGE.test(name));
  if (redirecting && !addressed && header.some((name) => /^source/i.test(name))) {
    const typed = header.findIndex((name) => /^type$/i.test(name));
    if (
      header.some((name) => LINK_LIST.test(name)) ||
      (typed >= 0 && body.some((cells) => /[a-z]/i.test(cells[typed] ?? "")))
    )
      return { why: "this lists links: Source is the page holding each link" };
  }
  const picks = pickColumns(
    header.map((name) => (addressed && /^source/i.test(name) ? "" : name)),
    body,
    columns
  );
  if (!body.some((cells) => cells.length > 1)) return { picks };
  const loose = columns.every((c) => c.loose);
  const filled = header.map((_, i) => i).filter((i) => body.some((cells) => cells[i]?.trim()));
  if (loose && picks[0] < 0) {
    const asking = filled.filter((i) => i !== picks[1] && body.some((cells) => ASKS.test(bare(cells[i] ?? ""))));
    if (asking.length === 1) picks[0] = asking[0];
  }
  for (const [index, { ok, optional }] of columns.entries()) {
    if ((optional && ok !== isAbsoluteUrl) || picks[index] >= 0) continue;
    const free = filled.filter((i) => !picks.includes(i) && body.some((cells) => ok(bare(cells[i] ?? ""))));
    const paired = columns.some((other, i) => i !== index && other.ok === ok && !loose);
    if (free.length === 1 && !paired) picks[index] = free[0];
    else if (free.length && (!loose || filled.length > 2))
      return {
        why: `it can't tell these columns apart: ${filled.map((i) => header[i] || `column ${i + 1}`).join(", ")}`
      };
  }
  return { picks };
}

/** @param {string[]} header @param {string[][]} body @param {Set<string>} left */
function hreflangPairs(header, body, left) {
  const lower = header.map((name) => name.toLowerCase());
  const pairs = lower.flatMap((name, code) => {
    const url = /hreflang \d+$/.test(name) ? lower.indexOf(`${name} url`) : -1;
    return url < 0 ? [] : [[code, url]];
  });
  if (!pairs.length) return null;
  const used = pairs.flat();
  /** @type {Map<string, string>} */
  const found = new Map();
  /** @type {Set<string>} */
  const entries = new Set();
  let mixed = false;
  for (const cells of body) {
    header.forEach((name, i) => {
      if (!used.includes(i) && cells[i]?.trim()) left.add(name || `column ${i + 1}`);
    });
    for (const [code, url] of pairs) {
      const pair = [code, url].map((i) => bare(cells[i] ?? ""));
      if (!pair.some(Boolean)) continue;
      const key = pair[0].toLowerCase();
      if (body.length > 1 && found.has(key) && found.get(key) !== pair[1]) mixed = true;
      found.set(key, pair[1]);
      entries.add(barred(pair));
    }
  }
  return { entries: [...entries], mixed };
}

/** @param {unknown} value @param {Column[]} [columns] @param {ToolNote[]} [notes] */
export function rows(value, columns, notes = []) {
  /** @type {string[]} */
  const all = [];
  let ruled = false;
  for (const raw of String(value ?? "")
    .replace(UNSEEN, "")
    .replace(/[^\S\t\r\n]/g, " ")
    .split(/\r\n?|\n/)) {
    const line = raw.trim().replace(/<(https?:\/\/[^<>\s]*)>/gi, "$1");
    if (/^[|:\s-]*---[|:\s-]*$/.test(line)) {
      if (line.includes("|") && all.at(-1)?.includes("|")) {
        if (all.filter((row) => isData(row) && row.includes("|")).length > 1) all.pop();
        else ruled = true;
      }
    } else if (line) all.push(line);
  }
  const data = all.filter(isData);
  let unnamed = false;
  for (
    let found = 0;
    found < 2 && columns && data.length && (columns !== FAQ_COLUMNS || all[0] === data[0]) && isHeading(data, columns);
    found++
  ) {
    const [top] = data;
    const labels = lineCells(top).filter((cell) => cell.trim());
    notes.push(info(`"${barred(labels.map((cell) => bare(cell)))}" was read as a heading and left out.`));
    if ((ruled && /^\|.*\|$/.test(top)) || (labels.length > 1 && !isHeading(data.slice(1), columns))) {
      unnamed = true;
      break;
    }
    all.splice(all.indexOf(top), 1);
    data.shift();
  }
  const top = data[0] ?? "";
  const by = /^\|.*\|$/.test(top) ? "" : [..."\t,|"].find((mark) => top.includes(mark));
  const split = (/** @type {string} */ line, /** @type {number | undefined} */ limit = undefined) =>
    by === "," ? csvCells(line, limit) : by ? line.split(by).map(unquote) : tableCells(line);
  const header = split(top).map((cell) => bare(cell));
  const labels = header.filter(Boolean);
  const headed =
    unnamed ||
    (data.length > 1 &&
      labels.length > 0 &&
      (ruled ||
        labels.every((name) => COLUMN.test(name)) ||
        (labels.every((name) => name.length < 40 && !/[?:/]|\.\w/.test(name)) &&
          labels.some((name) => columns?.some(({ names }) => names.test(name))))));
  if (headed) all.splice(all.indexOf(top), 1);
  const body = headed ? data.slice(1) : data;
  /** @type {Set<string>} */
  const left = new Set();
  let leftAddress = false;
  const noteLeft = () => {
    if (left.size)
      notes.push({
        level: leftAddress ? "warn" : "info",
        text: `Some columns of your paste were left out: ${[...left].join(", ")}. Check the result.`
      });
  };
  let table = null;
  const unclear = !headed && columns ? unheaded(body, columns) : "";
  if (columns && unclear) {
    notes.push(refusal(unclear, columns));
    return [];
  }
  if (headed && columns && header.length > 1) {
    const cells = body.map((line) => split(line, header.length));
    if (columns === LANGUAGE_COLUMNS) {
      const pairs = hreflangPairs(header, cells, left);
      if (pairs?.mixed) {
        notes.push(refusal("it holds several pages. Paste one page's row", columns));
        return [];
      }
      if (pairs) {
        noteLeft();
        return pairs.entries;
      }
    }
    const { picks, why } = tableColumns(header, cells, columns);
    if (why) {
      notes.push(refusal(why, columns));
      return [];
    }
    if (picks?.some((at, i) => at >= 0 && !columns[i].optional)) table = picks;
  }
  const guard = columns?.[0].guard;
  /** @type {string[]} */
  const unfilled = [];
  let written = 0;
  /** @param {string} from */
  const guarded = (from) => {
    const fault = guard?.(bare(from));
    if (fault) notes.push(error(fault));
    return fault;
  };
  const out = all.map((line) => {
    if (columns && isData(line)) {
      if (table) {
        const cells = split(line, header.length);
        if (cells.length > 1) {
          cells.forEach((cell, i) => {
            if (!cell.trim() || table.includes(i)) return;
            left.add(header[i] || `column ${i + 1}`);
            leftAddress ||= Boolean(isPath(cell.trim()));
          });
          const picked = table.map((at, i) => {
            const cell = plain((cells[at] ?? "").trim());
            return columns[i].loose ? cell.replace(/\|/g, "-") : cell;
          });
          const needed = picked.filter((_, i) => !columns[i].optional);
          const paired = columns.some((c, i) => i && !c.optional && c.ok === columns[0].ok && !c.loose);
          if (paired ? needed.some((cell) => !cell) : !picked.some(Boolean)) {
            unfilled.push(barred(cells));
            return "";
          }
          if (guarded(picked[0])) return "";
          written += 1;
          return barred(picked);
        }
      } else {
        const found = looseColumns(line, columns, body.length > 1);
        if (found && (!found.piped || body.length > 1)) {
          found.dropped.forEach((i) => left.add(`column ${i + 1}`));
          leftAddress ||= !found.piped || found.rest.some(isPath);
          return guarded(found.picked[0]) ? "" : barred(found.picked.map(plain));
        }
        if (guard && /\t|^\||^\S+,\S+$/.test(line)) {
          const from = lineCells(line).find((cell) => isPath(bare(cell)));
          if (from && guarded(from)) return "";
        }
      }
    }
    return barredLine(line);
  });
  noteLeft();
  if (unfilled.length)
    notes.push(
      (written ? warn : error)(
        `${unfilled.length} row${unfilled.length === 1 ? "" : "s"} with an empty address left out, such as "${unfilled[0]}".`
      )
    );
  return out.filter(Boolean);
}

/** @param {unknown} value @param {Column[]} [columns] @param {ToolNote[]} [notes] @param {string} [link] */
export function lines(value, columns, notes, link = "$2") {
  return rows(value, columns, notes)
    .map((line) => (link === "$2" ? line : barredPair(line)))
    .map((line) => unwrap(unlink(line.replace(MARKER, ""), link)))
    .filter((line) => line && !line.startsWith("#"));
}

/** @param {unknown} value */
const prose = (value) =>
  unlink(clean(value), "$1")
    .replace(/\*\*|^#+\s+/g, "")
    .replace(/\s+/g, " ");

/** @param {unknown} value */
const counted = (value) => unlink(String(value ?? ""), "$1").replace(/^\s*\d{1,3}[.)]\s+/gm, "");

/** @param {unknown} value */
const escapeAttr = (value) =>
  String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** @param {unknown} value */
const escapeXml = (value) => escapeAttr(value).replace(/'/g, "&apos;");

const WEB_ADDRESS =
  /^https?:\/\/(?:[^/?#\\]*@)?(\[[^\]]+\]|(?!\.)(?![^/?#:\\]*\.\.)[^\s%!"#$&'()*+,/:;<=>?@[\\\]^`{|}~]+)(?::\d+)?(?:[/?#\\]|$)/i;

const PUBLIC_NAME = /^((?!-)[^.]{1,63}(?<!-)\.)+([a-z]{2,}|xn--[a-z\d-]+)$/;
const BROKEN_SCHEME = /^(?:(?:[htps]{3,7}(?:\s*[:;]+[/\\]*|[.,]?[/\\]{2,}:?)|:[/\\]{2,})\s*)+/i;
const TWO_ADDRESSES = /^https?:(.*[\s|,;](https?:\/\/|www\.)|\/\/[^\s/|,;]+\/.*([\s|]\/|\s[\w-]+(\.[\w-]+)+\/))/i;
const UNSEEN = /[\u200B\u2060\uFEFF]/g;
const FILE_NAME =
  /\.(?:html?|php|aspx?|jsp|xml|txt|json|css|js|pdf|png|jpe?g|gif|svg|webp|avif|heic|bmp|tiff?|ico|csv|mp4|webm)$/i;
const HOST_NAME = /^(?:www\..+|localhost|\[.+|[\d.]+\.\d+|(?:[^.\s:@]+\.)+(?:\p{L}{2,}|xn--[\w-]+))$/iu;

/** @param {string} value */
export function isAbsoluteUrl(value) {
  if (!WEB_ADDRESS.test(value.trim())) return false;
  try {
    return Boolean(new URL(value));
  } catch {
    return false;
  }
}

/** @param {string} value */
function hostDoubt(value) {
  if (!isAbsoluteUrl(value)) return false;
  const typed = /** @type {RegExpExecArray} isAbsoluteUrl matched it */ (WEB_ADDRESS.exec(value.trim()))[1];
  const host = new URL(value).hostname.replace(/\.$/, "");
  if (host.startsWith("[")) return false;
  if (/^[\d.]+$/.test(host)) return typed.replace(/\.$/, "") !== host;
  return !PUBLIC_NAME.test(host);
}

/** @param {string} typed */
function startsWithHost(typed) {
  const first = typed
    .replace(/^\/\//, "")
    .split(/[/?#\\]/)[0]
    .replace(/\.?(:\d+)?$/, "");
  return HOST_NAME.test(first) && !FILE_NAME.test(first);
}

/** @param {string} typed */
const looksLikeAddress = (typed) =>
  !typed.startsWith("*") &&
  (BROKEN_SCHEME.test(typed) || startsWithHost(typed) || (!typed.startsWith("/") && typed.includes("://")));

/** @param {string} typed */
function meant(typed) {
  const rest = typed.replace(BROKEN_SCHEME, "");
  if (!startsWithHost(rest)) return "";
  const fixed = `${/^http[^s]/i.test(typed) ? "http" : "https"}://${rest.replace(/^\/\//, "")}`;
  return fixed !== typed && isAbsoluteUrl(fixed) && !hostDoubt(fixed) ? ` Did you mean ${fixed}?` : "";
}

/** @template [P=null] @param {{ code?: string, language?: string, filename?: string, notes?: ToolNote[], preview?: P, empty?: boolean, unusable?: boolean }} input */
const result = ({
  code = "",
  language = "text",
  filename = "",
  notes = [],
  preview,
  empty = false,
  unusable = false
}) => {
  const refused = notes.some((note) => note.refused);
  return {
    code: refused ? "" : code,
    language,
    filename,
    notes,
    preview: preview ?? null,
    ...(empty && !refused ? { empty } : {}),
    ...(unusable || refused ? { unusable: true } : {})
  };
};

/** @param {string} text @returns {ToolNote} */
export const warn = (text) => ({ level: "warn", text });
/** @param {string} text @returns {ToolNote} */
export const error = (text) => ({ level: "error", text });
/** @param {string} text @returns {ToolNote} */
export const info = (text) => ({ level: "info", text });

/** @param {string} label @param {string} value @param {{ min: number, max: number }} limits */
function lengthNotes(label, value, { min, max }) {
  const length = charCount(clean(value));
  if (!length) return [error(`Add a ${label}.`)];
  if (length > max)
    return [warn(`The ${label} is ${length} characters. Over ${max} usually gets cut off in search results.`)];
  if (length < min) return [warn(`The ${label} is ${length} characters. Under ${min} wastes space you could use.`)];
  return [];
}

/** @param {unknown} value */
const absoluteOnly = (value) => (isAbsoluteUrl(clean(value)) ? clean(value) : "");

/** @param {string} typed @param {string} otherwise */
const addressFault = (typed, otherwise) => (/^https?:\/\/[^/?#]/i.test(typed) ? "has a typo in its domain" : otherwise);

/** @param {string} subject @param {string} typed @param {string} [want] @param {string} [tail] */
const badAddress = (subject, typed, want = "must be a full URL", tail = "") =>
  error(`${subject} ${addressFault(typed, want)}${tail}.${meant(typed)}`);

/** @param {string} label @param {unknown} value */
function urlNote(label, value) {
  const url = clean(value);
  if (url && !isAbsoluteUrl(url))
    return [badAddress(`The ${label}`, url, "must be a full address starting with https://")];
  return [];
}

/** @param {unknown[]} typed */
const addressNotes = (typed, oneEach = true) =>
  [...new Set(typed.map(clean))]
    .filter(isAbsoluteUrl)
    .flatMap((url) => {
      if (hostDoubt(url)) return [warn(`Check "${url}": its website name looks mistyped.`)];
      if (/[,;]$|^[^?]*,[^,/]*$|,(\d{3}$|\d{4}-|[A-Z])/.test(url) || (oneEach && /[\s|]/.test(url)))
        return [warn(`Check "${url}": it has an extra space, | or separator.`)];
      return [];
    })
    .slice(0, 5);

/** @param {string} line @param {string} url */
const extraText = (line, url) =>
  isAbsoluteUrl(url) && (/[\s|]/.test(url) || TWO_ADDRESSES.test(url))
    ? `"${line}" has extra text after the URL. Write a space as %20 and | as %7C.`
    : "";

/** @param {string} line @param {RegExp} [extra] */
function listFault(line, extra = /[\s|]/) {
  if (TWO_ADDRESSES.test(line)) return `"${line}" has two addresses on one line, so it was left out.`;
  return isAbsoluteUrl(line) && extra.test(line) ? extraText(line, line) : "";
}

/** @param {unknown[]} typed */
const columnNotes = (...typed) =>
  typed.some((value) => clean(value).includes("\t"))
    ? [warn("A field holds a tab, so it may hold two spreadsheet columns. Check it.")]
    : [];

/** @param {string} line @param {string} what */
function joinedFault(line, what) {
  const joined = !line.includes("|") && /^(.+?)[\s;,=:>→–—｜¦-]+(https?:\/\/\S+)$/i.exec(line);
  return joined ? `Put | between ${what} and URL: ${joined[1]} | ${joined[2]}` : "";
}

/** @param {string} line */
const nameless = (line) =>
  !line.includes("|") && (isAbsoluteUrl(line) || looksLikeAddress(line))
    ? `Add a name and | before the URL in "${line}".`
    : "";

/** @param {unknown} value */
function twitterHandle(value) {
  const typed = clean(value);
  if (!typed) return { handle: "", notes: [] };
  const name = typed.replace(/^(?:https?:\/\/)?(?:www\.)?(?:twitter|x)\.com\//i, "").replace(/^@|[/?#].*$/g, "");
  if (/^\w{1,15}$/.test(name)) return { handle: `@${name}`, notes: [] };
  return {
    handle: "",
    notes: [error(`"${typed}" is not an X username and was left out.`)]
  };
}

/** @param {ToolValues} values */
export function metaTags(values) {
  const title = prose(values.title);
  const description = prose(values.description);
  const typedUrl = clean(values.url);
  const typedImage = clean(values.image);
  const url = absoluteOnly(typedUrl);
  const image = absoluteOnly(typedImage);
  const siteName = prose(values.siteName);
  const twitter = twitterHandle(values.twitterHandle);
  const robots = clean(values.robots) || "index, follow";
  const head = [
    `<title>${escapeAttr(title)}</title>`,
    `<meta name="description" content="${escapeAttr(description)}" />`,
    `<meta name="robots" content="${escapeAttr(robots)}" />`,
    url && `<link rel="canonical" href="${escapeAttr(url)}" />`,
    `<meta name="viewport" content="width=device-width, initial-scale=1" />`
  ];
  const social = [
    `<meta property="og:type" content="${escapeAttr(clean(values.type) || "website")}" />`,
    `<meta property="og:title" content="${escapeAttr(title)}" />`,
    `<meta property="og:description" content="${escapeAttr(description)}" />`,
    url && `<meta property="og:url" content="${escapeAttr(url)}" />`,
    siteName && `<meta property="og:site_name" content="${escapeAttr(siteName)}" />`,
    image && `<meta property="og:image" content="${escapeAttr(image)}" />`,
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}" />`,
    twitter.handle && `<meta name="twitter:site" content="${escapeAttr(twitter.handle)}" />`
  ];
  const code = [head, social].map((group) => group.filter(Boolean).join("\n")).join("\n\n");
  const notes = [
    ...lengthNotes("title", title, { min: 30, max: 60 }),
    ...lengthNotes("description", description, { min: 70, max: 160 }),
    ...urlNote("canonical URL", typedUrl),
    ...urlNote("image URL", typedImage),
    ...addressNotes([typedUrl, typedImage]),
    ...twitter.notes,
    ...columnNotes(values.title, values.description)
  ];
  if (!typedUrl) notes.push(warn("Add the page's canonical URL so search engines know which address to index."));
  if (!typedImage) notes.push(info("Add a share image (1200 × 630 px) so links look good on social apps and chat."));
  if (robots.includes("noindex")) notes.push(warn("noindex keeps this page out of Google. Use it only on purpose."));
  return result({
    unusable: !title || !description,
    code,
    language: "html",
    filename: "meta-tags.html",
    notes,
    preview: { kind: "serp", title, description, url }
  });
}

/** @param {ToolValues} values @param {TextMeasure} [measure] */
export function serpPreview(values, measure = estimateTextWidth) {
  const title = prose(values.title);
  const description = prose(values.description);
  const url = clean(values.url);
  const titleWidth = measure(title, SERP_LIMITS.titleFont);
  const descriptionWidth = measure(description, SERP_LIMITS.descriptionFont);
  const notes = columnNotes(values.title, values.description);
  if (!title) notes.push(error("Add a title."));
  else if (titleWidth > SERP_LIMITS.titlePx)
    notes.push(
      warn(
        `The title is about ${titleWidth}px wide. Google shows roughly ${SERP_LIMITS.titlePx}px on desktop, so the end will be cut.`
      )
    );
  if (!description) notes.push(warn("Without a description, Google picks text from the page itself."));
  else if (descriptionWidth > SERP_LIMITS.descriptionPxDesktop)
    notes.push(
      warn(
        `The description is about ${descriptionWidth}px wide. Desktop shows roughly ${SERP_LIMITS.descriptionPxDesktop}px.`
      )
    );
  else if (descriptionWidth > SERP_LIMITS.descriptionPxMobile)
    notes.push(
      info(
        `The description fits on desktop but phones show roughly ${SERP_LIMITS.descriptionPxMobile}px, so the end may be cut there.`
      )
    );
  notes.push(...urlNote("page URL", url), ...addressNotes([url]));
  return result({
    notes,
    preview: {
      kind: "serp",
      title,
      description,
      url: absoluteOnly(url),
      measurements: [
        { label: "Title", value: `${charCount(title)} characters · ~${titleWidth}px of ${SERP_LIMITS.titlePx}px` },
        {
          label: "Description",
          value: `${charCount(description)} characters · ~${descriptionWidth}px of ${SERP_LIMITS.descriptionPxDesktop}px`
        }
      ]
    }
  });
}

/** @param {string} image @param {string} pageUrl */
function previewImage(image, pageUrl) {
  if (!image || isAbsoluteUrl(image)) return image;
  if (/\s/.test(image) || !/[/.]/.test(image) || !isAbsoluteUrl(pageUrl)) return "";
  const first = image.split(/[/?#\\]/)[0];
  const isPath =
    /^\.{0,2}\//.test(image) ||
    (!/[,;:]/.test(first) &&
      !looksLikeAddress(image) &&
      (!first.includes(".") || FILE_NAME.test(first) || /\.\d+$/.test(first)));
  if (!isPath) return "";
  try {
    const resolved = new URL(image, pageUrl).href;
    return isAbsoluteUrl(resolved) ? resolved : "";
  } catch {
    return "";
  }
}

/** @param {ToolValues} values */
export function openGraph(values) {
  const title = prose(values.title);
  const description = prose(values.description);
  const typedUrl = clean(values.url);
  const typedImage = clean(values.image);
  const url = absoluteOnly(typedUrl);
  const image = absoluteOnly(typedImage);
  const imageAlt = prose(values.imageAlt);
  const siteName = prose(values.siteName);
  const locale = clean(values.locale).replace(
    /^([a-z]{2,3})[-_]([a-z]{2})$/i,
    (_, language, region) => `${language.toLowerCase()}_${region.toUpperCase()}`
  );
  const card = clean(values.twitterCard) || "summary_large_image";
  const twitter = twitterHandle(values.twitterSite);
  const tags = [
    `<meta property="og:type" content="${escapeAttr(clean(values.type) || "website")}" />`,
    `<meta property="og:title" content="${escapeAttr(title)}" />`,
    description && `<meta property="og:description" content="${escapeAttr(description)}" />`,
    url && `<meta property="og:url" content="${escapeAttr(url)}" />`,
    siteName && `<meta property="og:site_name" content="${escapeAttr(siteName)}" />`,
    /^[a-z]{2,3}_[A-Z]{2}$/.test(locale) && `<meta property="og:locale" content="${locale}" />`,
    image && `<meta property="og:image" content="${escapeAttr(image)}" />`,
    image && imageAlt && `<meta property="og:image:alt" content="${escapeAttr(imageAlt)}" />`,
    `<meta name="twitter:card" content="${escapeAttr(card)}" />`,
    twitter.handle && `<meta name="twitter:site" content="${escapeAttr(twitter.handle)}" />`,
    `<meta name="twitter:title" content="${escapeAttr(title)}" />`,
    description && `<meta name="twitter:description" content="${escapeAttr(description)}" />`,
    image && `<meta name="twitter:image" content="${escapeAttr(image)}" />`
  ].filter(Boolean);
  const notes = columnNotes(values.title, values.description);
  if (!title) notes.push(error("Add a title."));
  else if (charCount(title) > 70)
    notes.push(warn(`The title is ${charCount(title)} characters. Most apps cut it around 60 to 70.`));
  if (!typedImage) notes.push(warn("Add an image. Links without one show as a small grey card on most apps."));
  if (typedImage && !imageAlt) notes.push(info("Add image alt text for people using screen readers."));
  const shown = previewImage(typedImage, url);
  notes.push(...twitter.notes);
  if (locale && !/^[a-z]{2,3}_[A-Z]{2}$/.test(locale))
    notes.push(error(`"${locale}" was left out. Write a locale like en_US.`));
  notes.push(...urlNote("page URL", typedUrl), ...addressNotes([typedUrl, typedImage]));
  if (typedImage && shown && shown !== typedImage)
    notes.push(error(`The image URL "${typedImage}" is relative. Apps need the full address: ${shown}`));
  else notes.push(...urlNote("image URL", typedImage));
  if (!typedUrl) notes.push(warn("Add og:url so shares of different addresses count as one page."));
  return result({
    unusable: !title,
    code: tags.join("\n"),
    language: "html",
    filename: "open-graph.html",
    notes,
    preview: {
      kind: "social",
      title,
      description,
      url,
      image: shown,
      badImage: Boolean(typedImage && !shown),
      large: card === "summary_large_image"
    }
  });
}

export const SCHEMA_TYPES = [
  { value: "Organization", label: "Organization" },
  { value: "LocalBusiness", label: "Local business" },
  { value: "Article", label: "Article / blog post" },
  { value: "Product", label: "Product" },
  { value: "FAQPage", label: "FAQ page" },
  { value: "BreadcrumbList", label: "Breadcrumbs" },
  { value: "Event", label: "Event" },
  { value: "Person", label: "Person" },
  { value: "SoftwareApplication", label: "Software app" },
  { value: "WebSite", label: "Website (site name)" }
];

/** @param {string} line */
function splitPair(line) {
  const index = line.indexOf("|");
  return index === -1 ? [line.trim(), ""] : [line.slice(0, index).trim(), line.slice(index + 1).trim()];
}

const ASKS = /[?？؟]["'”’)]*$/;
const ASKED = /^(?:q|question)\s*(?:\d*\s*:|\d+[.)])\s*/i;
const ANSWERED = /^(?:a|answer)\s*(?:\d*\s*:|\d+[.)])\s*/i;

/** @param {unknown} text */
export function parseFaq(text, /** @type {ToolNote[]} */ notes = []) {
  /** @type {{ q: string, a: string, also?: string }[]} */
  const entries = [];
  let paired = false;
  const all = rows(text, FAQ_COLUMNS, notes).map((row) =>
    unlink(row, "$1 ($2)").replace(/\*\*/g, "").replace(BULLET, "")
  );
  const block = all.some((line) => ASKS.test(line) || ASKED.test(line.replace(MARKER, "")));
  for (const line of all) {
    const bare = unwrap(line.replace(MARKER, ""));
    if (/^q( \| |,\s*)a$/i.test(bare)) continue;
    const last = entries.at(-1);
    const asked = ASKED.exec(bare);
    const answered = last && ANSWERED.exec(bare);
    const pair =
      (!ASKS.test(bare) && /^("?)(.*?[?？؟])\1\s*[|,]\s*()(.+)$/.exec(bare)) ||
      ((!block || paired) && /^()(.*?[?？؟])()\s+(?:(?:[-–—]|[-=]*>|→)\s+)?(.+)$/.exec(bare)) ||
      ((!block || paired) && /^()(.*?)() \| (.+)$/.exec(bare));
    if (asked) {
      const [q, ...a] = bare.slice(asked[0].length).split(/\s+(?:a|answer)\s*\d*\s*:\s*/i);
      entries.push({ q, a: a.join(" ") });
    } else if (last && !last.q) last.q = bare;
    else if (pair && !answered) {
      paired = true;
      const answer = unwrap(pair[4]);
      entries.push({ q: pair[2], a: pair[4].startsWith('"') ? answer.replace(/""/g, '"') : answer });
    } else if (!last || (!answered && (paired || ASKS.test(bare)))) entries.push({ q: bare, a: "" });
    else {
      const more = answered ? bare.slice(answered[0].length) : line;
      if (!answered && last.a && /[?？؟]\s/.test(more)) last.also ??= more;
      last.a = `${last.a} ${more}`.trim();
    }
  }
  return entries;
}

/** @param {object} object @returns {Record<string, unknown>} */
function compact(object) {
  /** @type {Record<string, unknown>} */
  const out = {};
  for (const [key, value] of Object.entries(/** @type {Record<string, unknown>} plain JSON-LD data */ (object))) {
    if (value === "" || value === undefined || value === null) continue;
    if (Array.isArray(value) && !value.length) continue;
    if (typeof value === "object" && !Array.isArray(value)) {
      const inner = compact(value);
      if (Object.keys(inner).filter((k) => k !== "@type").length) out[key] = inner;
      continue;
    }
    out[key] = value;
  }
  return out;
}

const ISO_DATE =
  /^(\d{4})(?:-(\d{2})(?:-(\d{2})(?:T([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?)?)?$/;

/** @param {unknown} value */
function isoDate(value) {
  const text = clean(value).replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, "$1T");
  const match = ISO_DATE.exec(text);
  if (!match) return null;
  const [, year, month = "01", day = "01", hour, zone] = match;
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.getUTCDate() !== Number(day)) return null;
  return { text, day: Boolean(match[3]), time: Boolean(hour), zone: Boolean(zone) };
}

/** @param {unknown} value */
const schemaDate = (value) => {
  const date = isoDate(value);
  return date?.day ? date.text : "";
};

/** @param {string} typed */
function readPrice(typed) {
  const bare = typed.replace(/^\p{Sc}\s*/u, "");
  const price = /^\d+(\.\d+)?$/.test(bare) ? bare : "";
  const note = "Write the price as a plain number, like 49.00.";
  if (!typed || price === typed) return { price, notes: [] };
  return {
    price,
    notes: [error(`${note} ${price ? `"${typed}" was written as ${price}.` : "The offer was left out."}`)]
  };
}

/** @param {unknown} typed */
function currencyCode(typed) {
  const code = clean(typed).toUpperCase() || "USD";
  return /^[A-Z]{3}$/.test(code) ? code : "";
}

/** @param {ToolValues} values */
const postalAddress = (values) => ({
  "@type": "PostalAddress",
  streetAddress: clean(values.street),
  addressLocality: clean(values.city),
  addressRegion: clean(values.region),
  postalCode: clean(values.postalCode),
  addressCountry: clean(values.country)
});

/** @param {ToolValues} values */
export function schemaMarkup(values) {
  const type = clean(values.schemaType) || "Organization";
  const name = prose(values.name);
  const typedUrl = clean(values.url);
  const typedImage = clean(values.image);
  const url = absoluteOnly(typedUrl);
  const image = absoluteOnly(typedImage);
  const description = prose(values.description);
  const notes = columnNotes(values.name, values.description);
  const profiles = lines(values.sameAs, ADDRESSES, notes);
  const sameAs = profiles.filter((link) => isAbsoluteUrl(link) && !listFault(link));
  let data;
  let incomplete = false;
  /** @param {string} text */
  const missing = (text) => {
    incomplete = true;
    notes.push(error(text));
  };
  /** @param {string} label @param {unknown} value */
  const need = (label, value) => {
    if (!clean(value)) missing(`${type} needs ${label} for Google to use it.`);
  };
  switch (type) {
    case "LocalBusiness":
      data = {
        "@type": clean(values.businessType) || "LocalBusiness",
        name,
        url,
        image,
        description,
        telephone: clean(values.phone),
        priceRange: clean(values.priceRange),
        address: postalAddress(values),
        sameAs
      };
      need("a name", name);
      need("a street address", values.street);
      break;
    case "Article":
      data = {
        "@type": "Article",
        headline: name,
        description,
        image: image ? [image] : [],
        datePublished: schemaDate(values.datePublished),
        dateModified: schemaDate(values.dateModified),
        author: clean(values.author)
          ? { "@type": "Person", name: clean(values.author), url: absoluteOnly(values.authorUrl) }
          : null,
        publisher: clean(values.publisher) ? { "@type": "Organization", name: clean(values.publisher) } : null,
        mainEntityOfPage: url
      };
      need("a headline", name);
      if (name.length > 110) notes.push(warn("Keep the headline under 110 characters."));
      if (!typedImage) notes.push(warn("Google recommends an image for articles."));
      notes.push(...urlNote("author URL", values.authorUrl));
      if (!clean(values.datePublished)) notes.push(warn("Add the publish date."));
      break;
    case "Product": {
      const { price, notes: priceNotes } = readPrice(clean(values.price));
      data = {
        "@type": "Product",
        name,
        description,
        image: image ? [image] : [],
        sku: clean(values.sku),
        brand: clean(values.brand) ? { "@type": "Brand", name: clean(values.brand) } : null,
        offers: price
          ? {
              "@type": "Offer",
              url,
              price,
              priceCurrency: currencyCode(values.currency),
              availability: `https://schema.org/${clean(values.availability) || "InStock"}`
            }
          : null
      };
      need("a name", name);
      if (!clean(values.price)) missing("Product rich results need a price (or reviews or a rating).");
      notes.push(...priceNotes);
      if (!typedImage) notes.push(warn("Google recommends a product image."));
      break;
    }
    case "FAQPage": {
      const faq = parseFaq(values.faq, notes);
      data = {
        "@type": "FAQPage",
        mainEntity: faq
          .filter(({ a }) => a)
          .map(({ q, a }) => ({
            "@type": "Question",
            name: q,
            acceptedAnswer: { "@type": "Answer", text: a }
          }))
      };
      if (!faq.some(({ a }) => a)) incomplete = true;
      if (!faq.length) notes.push(error("Add at least one question and answer."));
      for (const { q, a, also } of faq) {
        if (!a) notes.push(error(`"${q}" has no answer and was left out.`));
        else if (!ASKS.test(q) || /^\[|\|/.test(q + a))
          notes.push(
            warn(`Check "${q}". The question should be on its own and end in ?, with only the answer after it.`)
          );
        if (also)
          notes.push(
            warn(`"${also}" was read as part of an answer. A new question goes on its own line, ending in ?.`)
          );
      }
      notes.push(
        info(
          "Google stopped showing FAQ rich results on 7 May 2026. The markup still helps Google, Bing and AI answer engines read your questions and answers."
        )
      );
      break;
    }
    case "BreadcrumbList": {
      const crumbs = lines(values.breadcrumbs, CRUMB_COLUMNS, notes, "$1 | $2")
        .flatMap((line) => (/\||:\/\//.test(line) ? line : line.split(/\s+[>›»]\s+/)))
        .map((line) => {
          const [crumbName, item] = splitPair(line);
          const fault = joinedFault(line, "name") || nameless(line) || extraText(line, item);
          return [crumbName, fault ? "" : item, fault];
        });
      data = {
        "@type": "BreadcrumbList",
        itemListElement: crumbs.map(([crumbName, item], index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: crumbName,
          item: absoluteOnly(item) || undefined
        }))
      };
      if (!crumbs.some(([crumbName]) => crumbName)) incomplete = true;
      if (crumbs.length < 2) notes.push(warn("Breadcrumbs usually have at least two levels."));
      crumbs.forEach(([crumbName, item, fault], index) => {
        if (fault) notes.push(error(fault));
        else if (index < crumbs.length - 1 && !item)
          notes.push(
            error(
              crumbName
                ? `"${crumbName}" needs a URL (only the last level may skip it).`
                : "A line has no name or URL. Write: Name | https://example.com/page"
            )
          );
        if (item && !isAbsoluteUrl(item)) notes.push(badAddress(`"${item}"`, item));
        notes.push(...addressNotes([item]));
      });
      break;
    }
    case "Event": {
      const online = values.eventMode === "online";
      data = {
        "@type": "Event",
        name,
        description,
        image: image ? [image] : [],
        startDate: schemaDate(values.startDate),
        endDate: schemaDate(values.endDate),
        eventAttendanceMode: `https://schema.org/${online ? "OnlineEventAttendanceMode" : "OfflineEventAttendanceMode"}`,
        eventStatus: "https://schema.org/EventScheduled",
        location: online
          ? { "@type": "VirtualLocation", url }
          : { "@type": "Place", name: clean(values.venue), address: postalAddress(values) },
        organizer: clean(values.publisher) ? { "@type": "Organization", name: clean(values.publisher) } : null
      };
      need("a name", name);
      need("a start date", values.startDate);
      if (!online) {
        need("a venue name", values.venue);
        need("a venue address", clean(values.city) || clean(values.street));
      } else need("the event URL", typedUrl);
      break;
    }
    case "Person":
      data = { "@type": "Person", name, url, image, jobTitle: clean(values.jobTitle), description, sameAs };
      need("a name", name);
      break;
    case "SoftwareApplication": {
      const typed = clean(values.price);
      const { price, notes: priceNotes } = readPrice(typed);
      data = {
        "@type": "SoftwareApplication",
        name,
        description,
        url,
        applicationCategory: clean(values.appCategory) || "BusinessApplication",
        operatingSystem: clean(values.operatingSystem) || "Web",
        offers:
          !typed || price
            ? compact({ "@type": "Offer", price: price || "0", priceCurrency: currencyCode(values.currency) })
            : null
      };
      need("a name", name);
      notes.push(...priceNotes);
      notes.push(
        info("Google shows software rich results only with a rating or reviews. Add them only if they are real.")
      );
      break;
    }
    case "WebSite":
      data = { "@type": "WebSite", name, alternateName: clean(values.alternateName), url };
      need("a name", name);
      need("the home page URL", typedUrl);
      break;
    default:
      data = {
        "@type": "Organization",
        name,
        url,
        logo: image,
        description,
        email: clean(values.email),
        telephone: clean(values.phone),
        sameAs
      };
      need("a name", name);
      if (!typedUrl) notes.push(warn("Add the home page URL."));
  }
  for (const [label, value] of [
    ["URL", typedUrl],
    ["image URL", typedImage]
  ])
    notes.push(...urlNote(label, value));
  for (const link of profiles) {
    const fault = listFault(link);
    if (fault) notes.push(error(fault));
    else if (!isAbsoluteUrl(link)) notes.push(badAddress(`Profile link "${link}"`, link));
  }
  notes.push(...addressNotes([typedUrl, typedImage, type === "Article" && values.authorUrl, ...sameAs]));
  for (const key of ["datePublished", "dateModified", "startDate", "endDate"]) {
    const value = clean(values[key]);
    if (value && !schemaDate(value))
      notes.push(error(`"${value}" is not a date, so it was left out. Use the format 2026-10-13.`));
  }
  const currency = clean(values.currency).toUpperCase();
  if (clean(values.price) && !currencyCode(values.currency))
    notes.push(error(`"${currency}" is not a currency code, like USD or EUR.`));
  const json = JSON.stringify({ "@context": "https://schema.org", ...compact(data) }, null, 2).replace(/</g, "\\u003c");
  return result({
    unusable: incomplete,
    code: `<script type="application/ld+json">\n${json}\n</script>`,
    language: "html",
    filename: `${type.toLowerCase()}-schema.html`,
    notes
  });
}

export const AI_SEARCH_BOTS = [
  "OAI-SearchBot",
  "ChatGPT-User",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "meta-webindexer",
  "Amzn-SearchBot",
  "Amzn-User"
];
export const AI_TRAINING_BOTS = [
  "GPTBot",
  "ClaudeBot",
  "Google-Extended",
  "Applebot-Extended",
  "CCBot",
  "meta-externalagent",
  "Amazonbot",
  "Bytespider"
];

/** @param {ToolValues} values */
export function robotsTxt(values) {
  /** @type {ToolNote[]} */
  const notes = [];
  const typedSitemaps = lines(values.sitemaps, ADDRESSES, notes)
    .map((line) => line.replace(/^sitemap\s*:\s*/i, ""))
    .filter(Boolean);
  const sitemaps = typedSitemaps.flatMap((url) => {
    const fault = listFault(url);
    if (!fault) return [isAbsoluteUrl(url) ? new URL(url).href : url];
    notes.push(error(fault));
    return [];
  });
  /** @type {{ allow: string[], disallow: string[] }} */
  const rules = { allow: [], disallow: [] };
  for (const box of /** @type {const} */ (["disallow", "allow"]))
    for (const line of lines(values[box], PATHS, notes)) {
      const directive = /^((?:dis)?allow)(\s*:|\s)/i.exec(line);
      const list = rules[/** @type {typeof box} */ (directive?.[1].toLowerCase() ?? box)];
      const rest = line.slice(directive?.[0].length).replace(/\s#.*/, "").trim();
      const parts = rest.split(/["']?[\s,;|]+["']?/);
      for (const typed of parts.every((part) => /^([/*]|https?:)/i.test(part)) ? parts : [rest]) {
        if (!BROKEN_SCHEME.test(typed) && /[\s,;|>]\*?\/|\s\||[\s,;|]https?:|[,;]\s|<|^[a-z-]+:\s/i.test(typed)) {
          notes.push(error(`"${typed}" was left out. Write one per line.`));
          continue;
        }
        if (!isAbsoluteUrl(typed) && looksLikeAddress(typed)) {
          notes.push(badAddress(`"${typed}"`, typed, "must be a path or a full URL", ", so it was left out"));
          continue;
        }
        const full = isAbsoluteUrl(typed);
        let path = full ? pathAndQuery(typed) : typed;
        if (path && !/^[/*]/.test(path)) path = `/${path}`;
        path = path.replace(/\s/g, "%20");
        if (!full && path !== typed) notes.push(warn(`"${typed}" was written as "${path}".`));
        if (path) list.push(path);
      }
    }
  const { allow, disallow } = rules;
  const blockAll = values.access === "block";
  const groups = [];
  const main = ["User-agent: *"];
  if (blockAll) main.push("Disallow: /");
  else {
    for (const path of allow) main.push(`Allow: ${path}`);
    for (const path of disallow) main.push(`Disallow: ${path}`);
    if (!allow.length && !disallow.length) main.push("Disallow:");
  }
  groups.push(main.join("\n"));
  const before = notes.length;
  const names = lines(values.customBlocked, CRAWLERS, notes, "$1");
  const whole = notes.length === before;
  const blocked = [
    ...(values.aiSearch === "block" ? AI_SEARCH_BOTS : []),
    ...(values.aiTraining === "block" ? AI_TRAINING_BOTS : []),
    ...names.flatMap((line) => {
      const rest = line.replace(/^user-agent\s*:|\s#.*/gi, "").trim();
      const names = /[/(:<]/.test(rest) ? [rest] : rest.split(/["']?\s*[,;|]\s*["']?|(?<=bot)\s+(?=\S*bot)/i);
      return names.filter((name) => {
        if (!name) return false;
        const bad = /[/(:<*]/.test(name) || looksLikeAddress(name);
        if (bad) notes.push(error(`"${name}" is not a crawler name, so it was left out.`));
        else if (/\s/.test(name)) notes.push(warn(`"${name}" is read as one crawler name. Write one per line.`));
        return !bad;
      });
    })
  ];
  if (blocked.length)
    groups.push(`${[...new Set(blocked)].map((bot) => `User-agent: ${bot}`).join("\n")}\nDisallow: /`);
  if (whole && /\t|^\s*\||,.*\n.*,/m.test(String(values.customBlocked ?? "")))
    notes.push(warn("Every table cell was read as a crawler name. Check the list."));
  if (blockAll) notes.push(error("This blocks every search engine from the whole site. Use it only on staging sites."));
  for (const sitemap of sitemaps) if (!isAbsoluteUrl(sitemap)) notes.push(badAddress(`Sitemap "${sitemap}"`, sitemap));
  notes.push(...addressNotes(typedSitemaps, false));
  if (!sitemaps.length) notes.push(info("Add your sitemap URL so crawlers find every page."));
  if (values.aiSearch === "block")
    notes.push(warn("Blocking AI search crawlers can keep your pages out of ChatGPT, Claude and Perplexity answers."));
  if (disallow.some((path) => /\.(css|js)$|\/(assets|static|_next)\//.test(path)))
    notes.push(warn("Blocking CSS or JavaScript stops Google from rendering your pages properly."));
  notes.push(
    info("robots.txt is public and only a request. It does not hide pages. Use noindex or a password for that.")
  );
  const footer = sitemaps
    .filter(isAbsoluteUrl)
    .map((sitemap) => `Sitemap: ${sitemap}`)
    .join("\n");
  return result({
    code: `${groups.join("\n\n")}${footer ? `\n\n${footer}` : ""}\n`,
    language: "text",
    filename: "robots.txt",
    notes
  });
}

/** @param {unknown} text */
export function parseRobots(text) {
  /** @type {RobotsGroup[]} */
  const groups = [];
  /** @type {RobotsGroup | null} */
  let current = null;
  let lastWasAgent = false;
  for (const raw of String(text ?? "").split(/\r\n|\r|\n/)) {
    const line = raw.replace(/#.*$/, "").trim();
    const match = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!match) continue;
    const field = match[1].toLowerCase();
    const value = match[2].trim();
    if (field === "user-agent" && value) {
      if (!lastWasAgent || !current) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((field === "allow" || field === "disallow") && current) {
      current.rules.push({ type: field, path: value });
      lastWasAgent = false;
    }
  }
  return groups;
}

/** @param {string} value */
function pathAndQuery(value) {
  try {
    const url = new URL(value);
    return `${url.pathname}${url.search}`;
  } catch {
    return value;
  }
}

/** @param {string} value */
const octets = (value) =>
  value
    .replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase())
    .replace(/[^\x21-\x7e]/gu, (char) => percentEncode(char));

/** @param {RobotsGroup[]} groups @param {string} agent @param {string} path */
export function robotsDecision(groups, agent, path) {
  const token = agent.toLowerCase();
  // upstream: https://www.rfc-editor.org/rfc/rfc9309 — the longest matching user-agent group wins; "*" is the fallback.
  let best = 0;
  /** @type {RobotsRule[]} */
  let rules = [];
  let matchedAgent = "";
  for (const group of groups) {
    for (const name of group.agents) {
      if (name !== "*" && token.includes(name) && name.length >= best) {
        if (name.length > best) rules = [];
        best = name.length;
        rules.push(...group.rules);
        matchedAgent = name;
      }
    }
  }
  if (!best) {
    for (const group of groups) if (group.agents.includes("*")) rules.push(...group.rules);
    matchedAgent = rules.length || groups.some((g) => g.agents.includes("*")) ? "*" : "";
  }
  /** @type {RobotsRule | null} */
  let winner = null;
  let longest = 0;
  const target = octets(path);
  for (const rule of rules) {
    const pattern = octets(rule.path);
    if (!robotsRuleMatches(pattern, target)) continue;
    const { length } = pattern;
    if (!winner || length > longest || (length === longest && rule.type === "allow")) {
      winner = rule;
      longest = length;
    }
  }
  return { allowed: !winner || winner.type === "allow", winner, matchedAgent, rules };
}

export const TRAINING_USAGE_TOKEN = "__usage_ai-training";
const USAGE_TOKEN_AGENTS = new Set(["claudebot"]);

/** @param {RobotsGroup[]} groups @param {string} agent @param {string} path @returns {ReturnType<typeof robotsDecision> & { usageToken?: boolean }} */
export function agentDecision(groups, agent, path) {
  const own = robotsDecision(groups, agent, path);
  if (!USAGE_TOKEN_AGENTS.has(agent.toLowerCase()) || (own.matchedAgent && own.matchedAgent !== "*")) return own;
  const usage = robotsDecision(groups, TRAINING_USAGE_TOKEN, path);
  return usage.matchedAgent === TRAINING_USAGE_TOKEN && !usage.allowed ? { ...usage, usageToken: true } : own;
}

/** @param {string} typed */
function testedPath(typed) {
  if (!typed) return "/";
  if (isAbsoluteUrl(typed)) return pathAndQuery(typed);
  if (looksLikeAddress(typed)) return "";
  if (typed.startsWith("/")) return typed;
  if (/\s/.test(typed) || /^[a-z][a-z\d+.-]*:/i.test(typed)) return "";
  return `/${typed}`;
}

/** @param {ToolValues} values */
export function robotsTest(values) {
  const groups = parseRobots(values.robots);
  const agent = clean(values.userAgent) || "Googlebot";
  const path = testedPath(lines(values.path).join(" "));
  if (!path)
    return result({
      empty: !clean(values.robots),
      notes: [{ ...error("Enter a path starting with / or a full http(s) URL."), field: "path" }]
    });
  const { allowed, winner, matchedAgent, usageToken } = agentDecision(groups, agent, path);
  const notes = [];
  const ignored = String(values.robots ?? "")
    .split(/\r\n?|\n/)
    .map((line) => line.replace(/#.*/, "").trim())
    .filter((line) => line && !/^[A-Za-z-]+\s*:/.test(line));
  if (ignored.length)
    notes.push(
      warn(
        `"${ignored[0]}" is not a robots.txt rule, so it was ignored, as crawlers would${ignored.length > 1 ? `. Lines like this: ${ignored.length}` : ""}.`
      )
    );
  if (usageToken)
    notes.push(
      info(
        `No group names ${agent}, so it follows the User-agent: ${TRAINING_USAGE_TOKEN} group, which Anthropic honours for training. Other training crawlers ignore that group so far.`
      )
    );
  if (!groups.length)
    notes.push(info("No rules found, so everything is allowed. Paste the contents of your robots.txt."));
  if (!matchedAgent && groups.length) notes.push(info(`No group applies to ${agent}, so it may crawl everything.`));
  return result({
    empty: !clean(values.robots),
    notes,
    preview: {
      kind: "verdict",
      ok: allowed,
      headline: allowed ? `Allowed: ${agent} may crawl ${path}` : `Blocked: ${agent} may not crawl ${path}`,
      details: [
        matchedAgent
          ? { label: "Group used", value: `User-agent: ${matchedAgent}` }
          : { label: "Group used", value: "No group applies", plain: true },
        winner
          ? { label: "Deciding rule", value: `${winner.type === "allow" ? "Allow" : "Disallow"}: ${winner.path}` }
          : { label: "Deciding rule", value: "No rule matched", plain: true }
      ]
    }
  });
}

/** @param {string} line */
function llmsLink(line) {
  const markdown = /^\[([^\]]*)\]\(([^)]*)\)\s*(?:[:|–—-]\s*(.*))?$/.exec(line);
  if (markdown) return { title: markdown[1] || markdown[2], url: markdown[2], note: markdown[3] || "" };
  if (isAbsoluteUrl(line) && !line.includes("|")) return { title: line, url: line, note: "" };
  const [title, rest] = splitPair(line);
  if (isAbsoluteUrl(title) && rest && !rest.includes("://")) return { title, url: title, note: rest };
  const [url, note] = splitPair(rest);
  return { title: title || url, url, note };
}

/** @param {ToolValues} values */
export function llmsTxt(values) {
  const name = prose(values.siteName);
  const summary = prose(clean(values.summary).replace(/^>\s*/gm, ""));
  const details = clean(values.details).replace(/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm, "**$1**");
  const out = [`# ${name || "Your site"}`, ""];
  if (summary) out.push(`> ${summary}`, "");
  if (details) out.push(details, "");
  /** @type {ToolNote[]} */
  const notes = [];
  let section = null;
  let sectionStart = 0;
  let sectionLinks = 0;
  let sectionLeft = 0;
  let linkCount = 0;
  let left = 0;
  const closeSection = () => {
    if (sectionLeft && !sectionLinks) out.length = sectionStart;
    sectionLinks = 0;
    sectionLeft = 0;
  };
  for (const line of rows(values.links, LINK_COLUMNS, notes)) {
    if (line.startsWith("#")) {
      const heading = line.replace(/^#+\s*/, "");
      if (!heading) continue;
      closeSection();
      sectionStart = out.length;
      if (section && out[out.length - 1] !== "") out.push("");
      section = heading;
      out.push(`## ${section}`, "");
      continue;
    }
    if (!section) {
      section = "Docs";
      sectionStart = out.length;
      out.push("## Docs", "");
    }
    const typed = unwrap(line.replace(MARKER, "").replace(/\*\*/g, ""));
    const paired = barredPair(typed);
    const entry = paired === typed ? typed : paired.replace(/,(?!.*\|)/, " | ");
    const { title, url, note } = llmsLink(entry);
    const fault = extraText(entry, url) || (isAbsoluteUrl(url) ? "" : joinedFault(entry, "title"));
    if (fault || !isAbsoluteUrl(url)) {
      notes.push(
        !fault && !entry.includes("|") && looksLikeAddress(entry)
          ? badAddress(`"${entry}"`, entry)
          : error(
              fault ||
                (title
                  ? `"${title}" needs a full URL, like "${title} | https://example.com/page".${meant(url || title)}`
                  : "A line has no title or URL. Write: Title | https://example.com/page")
            )
      );
      sectionLeft += 1;
      left += 1;
      continue;
    }
    notes.push(...addressNotes([url]));
    const href = url.replace(/[()]/g, percentEncode);
    out.push(`- [${title.replace(/[\\[\]]/g, "\\$&")}](${href})${note ? `: ${note}` : ""}`);
    linkCount += 1;
    sectionLinks += 1;
  }
  closeSection();
  if (left)
    notes.push(
      warn(`Left out ${left} line${left === 1 ? "" : "s"} with errors, so the file holds only working links.`)
    );
  if (!name) notes.push(error("Add the site name. It becomes the file's only H1."));
  if (!summary) notes.push(warn("Add a one-line summary. Tools read it first."));
  if (!linkCount) notes.push(warn("Add the pages that matter most, one per line."));
  notes.push(
    info(
      "llms.txt is a proposed standard (llmstxt.org). No major AI search engine has said it reads it yet, so treat it as cheap insurance, not a ranking lever."
    )
  );
  return result({
    code: `${out.join("\n").trim()}\n`,
    language: "markdown",
    filename: "llms.txt",
    notes,
    unusable: !name
  });
}

/** @param {string} code @param {string} typed */
function unknownSubtag(code, typed) {
  const [language, ...rest] = code.split("-");
  const typedParts = typed.split(/[-_]/);
  const regionAt = rest.findIndex((part) => part.length === 2);
  const region = rest[regionAt];
  try {
    if (
      language.length === 2 &&
      new Intl.DisplayNames(["en"], { type: "language", fallback: "none" }).of(language) == null
    )
      return `"${typedParts[0]}" isn't an ISO 639-1 language code`;
    if (
      region &&
      (NOT_COUNTRIES.has(region) ||
        new Intl.DisplayNames(["en"], { type: "region", fallback: "none" }).of(region) == null)
    )
      return `"${typedParts[regionAt + 1]}" isn't an ISO 3166-1 country code`;
  } catch {
    return "";
  }
  return "";
}

const HREFLANG_PATTERN = /^(x-default|[a-z]{2}(-[A-Z][a-z]{3})?(-[A-Z]{2})?)$/;
const NOT_COUNTRIES = new Set("AC CP CQ DG EA EU EZ IC SU TA UN XA XB XK ZZ".split(" "));

/** @param {unknown} code */
export function normalizeHreflang(code) {
  const parts = clean(code).split(/[-_]/);
  if (parts[0].toLowerCase() === "x" && parts[1]?.toLowerCase() === "default") return "x-default";
  return parts
    .map((part, index) => {
      if (index === 0) return part.toLowerCase();
      if (part.length === 4) return part[0].toUpperCase() + part.slice(1).toLowerCase();
      return part.toUpperCase();
    })
    .join("-");
}

const CODE_THEN_ADDRESS = /^([a-z]+(?:[-_][a-z0-9]+)*)[\s,;=:>–—｜¦-]+(\S+)$/i;

/** @param {string} line */
function missingBar(line) {
  const match = !/\||^(https?:|www\.)/i.test(line) && !BROKEN_SCHEME.test(line) && CODE_THEN_ADDRESS.exec(line);
  return match && /[./]/.test(match[2]) ? `${match[1]} | ${match[2]}` : "";
}

/** @param {string} line @param {string} code @param {string} url */
function hreflangShape(line, code, url) {
  const fixed = missingBar(line);
  if (fixed) return `Put | between code and URL: ${fixed}`;
  if (isAbsoluteUrl(code) || looksLikeAddress(code) || code.startsWith("/"))
    return HREFLANG_PATTERN.test(normalizeHreflang(url))
      ? `Put the language code first: ${url} | ${code}`
      : `Add a language code and | before the URL in "${line}".`;
  return extraText(line, url);
}

/** @param {string} typed @param {string} url */
function hreflangEntry(typed, url, barred = "") {
  const normal = normalizeHreflang(typed);
  const valid = HREFLANG_PATTERN.test(normal);
  return { typed: clean(typed), code: valid ? normal : clean(typed), valid, url, barred };
}

/** @param {ToolValues} values */
export function hreflang(values) {
  /** @type {ToolNote[]} */
  const notes = [];
  const entries = lines(values.entries, LANGUAGE_COLUMNS, notes, "$1 | $2").map((line) => {
    const [code, url] = splitPair(line);
    return hreflangEntry(code, url, hreflangShape(line, code, url));
  });
  const xDefault = clean(values.xDefault);
  if (xDefault) entries.push(hreflangEntry("x-default", xDefault, extraText(xDefault, xDefault)));
  const seen = new Set();
  const kept = [];
  for (const { typed, code, valid, url, barred } of entries) {
    if (barred) {
      notes.push(error(barred));
      continue;
    }
    const before = notes.length;
    const problem = valid && code !== "x-default" ? unknownSubtag(code, typed) : "";
    if (!typed) notes.push(error("A line has no language code. Write: en-GB | https://example.com/page"));
    else if (!valid)
      notes.push(
        error(`"${typed}" is not a valid language code. Use a language, optionally with a region, like en or en-GB.`)
      );
    else if (problem) notes.push(error(`"${typed}": ${problem}. Use codes like en or en-GB.`));
    if (/^[a-z]{2}-(UK)$/.test(code))
      notes.push(
        error(`"${typed}" should be ${code.replace("UK", "GB")}. The region code for the United Kingdom is GB.`)
      );
    if (!isAbsoluteUrl(url)) notes.push(badAddress(`The URL for ${typed}`, url));
    if (seen.has(code)) notes.push(error(`${typed} is listed twice. Each language needs exactly one URL.`));
    if (notes.length > before) continue;
    seen.add(code);
    kept.push({ code, url: sitemapLoc(url) });
  }
  notes.push(
    ...addressNotes(
      entries.map(({ url }) => url),
      false
    )
  );
  const left = entries.length - kept.length;
  if (left)
    notes.push(warn(`${left} language version${left === 1 ? "" : "s"} left out, so the code holds only valid tags.`));
  if (entries.length && !entries.some(({ code }) => code === "x-default"))
    notes.push(info("Add an x-default URL for visitors whose language you don't serve."));
  if (!entries.length) notes.push(info("Add one language version per line, like en-GB | https://example.com/uk/."));
  else if (kept.length < 2) notes.push(warn("hreflang needs at least two language versions."));
  notes.push(info("Every version must list all the others and itself. Paste the same block on each page."));
  const format = values.format || "html";
  let code;
  if (format === "header") {
    code = `Link: ${kept.map(({ code: lang, url }) => `<${url}>; rel="alternate"; hreflang="${lang}"`).join(", ")}`;
  } else if (format === "sitemap") {
    const links = kept.map(
      ({ code: lang, url }) =>
        `    <xhtml:link rel="alternate" hreflang="${escapeXml(lang)}" href="${escapeXml(url)}" />`
    );
    const pages = new Set(kept.filter(({ code: lang }) => lang !== "x-default").map(({ url }) => url));
    const urls = [...pages].map((url) => `  <url>\n    <loc>${escapeXml(url)}</loc>\n${links.join("\n")}\n  </url>`);
    code = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"\n        xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>`;
  } else {
    code = kept
      .map(({ code: lang, url }) => `<link rel="alternate" hreflang="${escapeAttr(lang)}" href="${escapeAttr(url)}" />`)
      .join("\n");
  }
  const filename =
    format === "sitemap" ? "sitemap-hreflang.xml" : format === "header" ? "hreflang-header.txt" : "hreflang.html";
  return result({
    empty: !entries.length,
    code: kept.length ? code : "",
    language: format === "header" ? "text" : format === "sitemap" ? "xml" : "html",
    filename,
    notes
  });
}

const UNSAFE_REDIRECT_CHARS = /[\s;{}"'<>`\\]/;
/** @param {string} to */
const safeRedirectTarget = (to) =>
  (to.startsWith("/") || isAbsoluteUrl(to)) && !to.startsWith("//") && !UNSAFE_REDIRECT_CHARS.test(to);

const PLACEHOLDER_ORIGIN = "http://site.invalid";
const PLATFORM_NAMES = { netlify: "Netlify", vercel: "Vercel", nextjs: "Next.js" };

/** @param {string} value */
const encodeNonAscii = (value) => value.replace(/[^\x00-\x7f]+/g, (run) => encodeURIComponent(run));
/** @param {string} value */
const upperEscapes = (value) => value.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase());
/** @param {string} value */
const encodedPart = (value) => upperEscapes(encodeNonAscii(value));
/** @param {string} value */
const decodedPart = (value) =>
  value.replace(/(%(?!2f)[0-9a-f]{2})+/gi, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      return run;
    }
  });
/** @param {string} value */
const regexEscape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** @param {string} value */
const routePattern = (value) => value.replace(/[\\()[\]{}:*+?!]/g, "\\$&");

/** @param {string} value */
function splitQuery(value) {
  const at = value.indexOf("?");
  return at === -1 ? [value, ""] : [value.slice(0, at), value.slice(at + 1)];
}

/** @param {string} url @param {string} query */
function withQuery(url, query) {
  const hash = url.indexOf("#");
  return hash === -1 ? `${url}${query}` : `${url.slice(0, hash)}${query}${url.slice(hash)}`;
}

/** @param {unknown} text @param {unknown} [defaultStatus] */
export function parseRedirects(text, defaultStatus = "301", /** @type {ToolNote[]} */ notes = []) {
  return lines(text, REDIRECT_COLUMNS, notes).map((line) => {
    const apache = /^redirect(permanent|temp)?\s+(?:(30[1278]|permanent|temp)\s+)?(?=\/)/i.exec(line);
    const rest = line.slice(apache?.[0].length).replace(/\s*([-=]+>|→|\|)\s*(?=["'“]?(\/|https?:|30[1278]\b))/g, " ");
    let parts = rest.split(/\s+/);
    if (parts.length === 1) parts = rest.split(",");
    parts = parts.map((part) => plain(part.replace(/^[,;"'“”‘’]+|[,;"'“”‘’]+$/g, ""))).filter(Boolean);
    if (/^30[1278]$/.test(parts[0])) parts.push(/** @type {string} */ (parts.shift()));
    if (apache)
      parts.splice(2, 0, (apache[2] || apache[1] || "temp").replace(/permanent/i, "301").replace(/temp/i, "302"));
    const [from = "", to = "", typed, ...more] = parts;
    const known = /^30[1278]$/.test(typed ?? "");
    const extra = [...(typed && !known ? [typed] : []), ...more].join(" ");
    const typo = parts.some((part, index) => {
      const next = parts[index + 1];
      if (!/^https?:\/\//i.test(part)) return false;
      if (!isAbsoluteUrl(part)) return true;
      return (
        /^https?:\/\/[^/?#]+$/i.test(part) &&
        Boolean(next) &&
        !/^(\/|https?:|30[1278]$)/i.test(next) &&
        (next.startsWith(".") || hostDoubt(part))
      );
    });
    return { line, typo, from, to, status: known ? typed : String(defaultStatus), extra };
  });
}

/** @param {string} platform @param {{ from: string, to: string, status: string, line?: string, typo?: boolean, extra?: string }} rule */
function redirectRule(platform, rule) {
  const full = isAbsoluteUrl(rule.from) ? new URL(rule.from) : null;
  const from = full ? `${full.pathname}${full.search}` : rule.from;
  const [path, query] = splitQuery(from);
  let key = decodedPart(new URL(`${PLACEHOLDER_ORIGIN}${path.startsWith("/") ? path : "/"}`).pathname);
  if (platform === "nginx" || platform === "apache") key = key.replace(/\/{2,}/g, "/");
  if (platform === "netlify" || platform === "nextjs") key = key.replace(/(.)\/+$/, "$1");
  if (platform === "nextjs") key = key.toLowerCase();
  return {
    ...rule,
    from,
    host: full?.host ?? "",
    path,
    query: encodedPart(query),
    params: [...new URLSearchParams(query)],
    key
  };
}

/** @param {string} to @param {string} siteHost */
function localTarget(to, siteHost) {
  const absolute = isAbsoluteUrl(to);
  const url = new URL(absolute ? to : `${PLACEHOLDER_ORIGIN}${to}`, PLACEHOLDER_ORIGIN);
  const external = absolute && url.host !== siteHost;
  return { external, host: absolute ? url.host : "", path: url.pathname, query: url.search.slice(1) };
}

/** @param {string} platform @param {ReturnType<typeof redirectRule>} rule */
function unmatchable(platform, rule) {
  if (rule.path.includes("*"))
    return `"${rule.from}" uses a wildcard. This tool writes exact paths only, so list each old URL on its own line.`;
  if (platform === "netlify" && /\/:/.test(rule.path))
    return `"${rule.from}" has a part starting with ":", which Netlify reads as a placeholder.`;
  if (!rule.query || !(platform in PLATFORM_NAMES)) return "";
  const keys = rule.params.map(([name]) => name);
  if (new Set(keys).size < keys.length || rule.params.some(([name, value]) => !name || !value))
    return `"${rule.from}" can't be matched on ${PLATFORM_NAMES[/** @type {keyof typeof PLATFORM_NAMES} */ (platform)]}: each query parameter needs one name and one value.`;
  return "";
}

/** @param {string} platform @param {ReturnType<typeof redirectRule>} rule */
function lineProblem(platform, rule) {
  if (rule.typo) return `"${rule.line}" has a typo in its domain.`;
  if (!rule.to) return `"${rule.from || rule.line}" has no destination. Write: /old-page /new-page`;
  if (rule.extra || /,(\/|https?:)/.test(`${rule.from} ${rule.to}`))
    return `"${rule.line}" has extra text${rule.extra && `: "${rule.extra}"`}. Write one per line: /old-page /new-page.`;
  if (
    !rule.from.startsWith("/") ||
    rule.from.startsWith("//") ||
    UNSAFE_REDIRECT_CHARS.test(rule.from) ||
    rule.from.includes("#")
  )
    return `"${rule.from.includes("/") ? rule.from : rule.line}" must be a path like /old-page.${meant(rule.from)}`;
  if (!safeRedirectTarget(rule.to))
    return `"${rule.to}" must be a path like /new-page or an https:// address.${meant(rule.to)}`;
  return unmatchable(platform, rule);
}

/** @param {ToolValues} values */
export function redirects(values) {
  const platform = String(values.platform || "apache");
  /** @type {ToolNote[]} */
  const notes = [];
  const parsed = parseRedirects(values.rules, values.status || "301", notes);
  const rules = parsed.map((rule) => redirectRule(platform, rule));
  const siteHosts = [...new Set(rules.map((rule) => rule.host).filter(Boolean))];
  const siteHost = siteHosts.length === 1 ? siteHosts[0] : "";
  const keepsQuery = platform in PLATFORM_NAMES;
  /** @type {Map<string, ReturnType<typeof redirectRule>>} */
  const bySource = new Map();
  const extraSpellings = [];
  let rejected = 0;
  /** @type {string[]} */
  const written = [];
  for (const [index, rule] of rules.entries()) {
    let problem = lineProblem(platform, rule);
    const id = `${rule.key}?${rule.query}`;
    const first = bySource.get(id);
    const respelled =
      first && first.path !== rule.path && first.to === rule.to && first.status === rule.status && !problem;
    if (first && !respelled) problem ||= `${rule.from} is redirected twice. Only the first rule will run.`;
    if (problem) {
      notes.push(error(problem));
      rejected += 1;
      continue;
    }
    written.push(parsed[index].from, rule.to);
    if (respelled) extraSpellings.push(rule);
    else bySource.set(id, rule);
  }
  const usable = [...bySource.values()];

  /** @typedef {ReturnType<typeof redirectRule>} Rule */
  /** @param {Set<Rule>} dropped @param {Rule} rule @param {string} requested */
  const follow = (dropped, rule, requested) => {
    const target = localTarget(rule.to, rule.host || siteHost);
    if (target.external) return undefined;
    let query = target.query || requested;
    if (rule.query && !keepsQuery) query = target.query;
    else if (target.query && (platform === "vercel" || platform === "nextjs")) {
      const merged = new URLSearchParams(requested);
      for (const [name, value] of new URLSearchParams(target.query)) merged.set(name, value);
      query = merged.toString();
    }
    const key = redirectRule(platform, { from: target.path, to: "", status: "" }).key;
    const params = new URLSearchParams(query);
    const withSameQuery = usable.filter(
      (other) =>
        !dropped.has(other) &&
        other.key === key &&
        other.query &&
        (keepsQuery ? other.params.every(([name, value]) => params.get(name) === value) : other.query === query)
    );
    const plain = bySource.get(`${key}?`);
    const match =
      withSameQuery.sort((a, b) => b.params.length - a.params.length)[0] ??
      (plain && !dropped.has(plain) ? plain : undefined);
    if (!match) return undefined;
    if (keepsQuery) params.sort();
    return { rule: match, query: keepsQuery ? params.toString() : query };
  };
  /** @param {Set<Rule>} dropped @param {Rule} start */
  const walk = (dropped, start) => {
    const path = [start];
    const states = new Map([[`${usable.indexOf(start)}?${start.query}`, 0]]);
    let step = follow(dropped, start, start.query);
    while (step && path.length <= usable.length * 4) {
      const state = `${usable.indexOf(step.rule)}?${step.query}`;
      const seenAt = states.get(state);
      if (seenAt !== undefined) return { path, cycle: path.slice(seenAt) };
      states.set(state, path.length);
      path.push(step.rule);
      step = follow(dropped, step.rule, step.query);
    }
    return { path, cycle: step ? path : null };
  };
  /** @type {Set<Rule>} */
  const looping = new Set();
  /** @type {Set<Rule>} */
  const leadsToLoop = new Set();
  const dropped = () => new Set([...looping, ...leadsToLoop]);
  for (let found = true; found;) {
    found = false;
    const gone = dropped();
    const stuck = [];
    for (const start of usable.filter((rule) => !gone.has(rule))) {
      const { cycle } = walk(gone, start);
      if (!cycle) continue;
      stuck.push(start);
      if (cycle.some((rule) => looping.has(rule))) continue;
      found = true;
      const members = [...new Set(cycle)];
      members.forEach((member) => looping.add(member));
      const [first] = members;
      if (members.length === 1) {
        const why =
          keepsQuery && first.query
            ? " The platform keeps the query string, so the new address matches again."
            : /^(https?:)?\/\//.test(first.to)
              ? " These rules match the path only, so they can't change http to https."
              : "";
        notes.push(error(`${first.from} redirects to itself.${why}`));
      } else
        notes.push(
          error(`Redirect loop: ${[...members, first].map((rule) => rule.from).join(" → ")}. Those rules are left out.`)
        );
    }
    for (const rule of stuck) if (!looping.has(rule)) leadsToLoop.add(rule);
  }
  const gone = dropped();
  for (const rule of usable) {
    if (looping.has(rule)) continue;
    if (leadsToLoop.has(rule)) {
      notes.push(error(`${rule.from} leads into a redirect loop, so it is left out.`));
      continue;
    }
    const { path: hops } = walk(gone, rule);
    const end = hops[hops.length - 1].to;
    if (hops.length > 1)
      notes.push(
        warn(`Chain: ${[...hops.map((hop) => hop.from), end].join(" → ")}. Point ${rule.from} straight at ${end}.`)
      );
  }
  notes.push(...addressNotes(written, false));
  const broken = (/** @type {Rule} */ rule) => gone.has(rule);
  const valid = [...usable, ...(platform === "netlify" ? extraSpellings : [])]
    .filter((rule) => !broken(bySource.get(`${rule.key}?${rule.query}`) ?? rule))
    .sort((a, b) => Number(!a.query) - Number(!b.query) || b.params.length - a.params.length);
  const left = rejected + looping.size + leadsToLoop.size;
  if (!rules.length) notes.push(info("Add one redirect per line: /old-page /new-page"));
  if (left)
    notes.push(
      warn(`Left out ${left} line${left === 1 ? "" : "s"} with errors, so the file holds only working rules.`)
    );
  if (platform === "netlify") {
    if (valid.some((rule) => rule.query))
      notes.push(
        warn("Query string rules work on Netlify only. Cloudflare Pages can't match them and skips those lines.")
      );
    if (valid.some((rule) => rule.to.startsWith("http://")))
      notes.push(warn("Cloudflare Pages skips http:// destinations. Use https:// there."));
  }
  const moved = valid.some((rule) => {
    const target = localTarget(rule.to, rule.host || siteHost);
    return target.external && usable.some((other) => other.path === target.path);
  });
  if (moved)
    notes.push(info("These rules match the path only, so put them on the old domain. On the new one they would loop."));
  else if (siteHosts.length)
    notes.push(info("These rules match the path only, so they apply to every domain the server answers."));

  let code;
  let filename;
  let language = "text";
  /** @param {ReturnType<typeof redirectRule>} rule */
  const routeRedirect = (rule) => {
    let path = encodedPart(rule.path);
    if (platform === "nextjs") path = path.replace(/(.)\/+$/, "$1");
    let destination = encodeNonAscii(rule.to).replace(/\$/g, "%24");
    const [, origin = "", rest] = /** @type {RegExpMatchArray} */ (
      destination.match(/^((?:https?:)?\/\/[^/?#]+)?(.*)$/)
    );
    destination =
      origin +
      rest.replace(/^[^?#]*|#.*$/g, (part) =>
        part.replace(/[:()*+]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
      );
    return {
      source: routePattern(path),
      ...(rule.query && {
        has: rule.params.map(([name, value]) => ({ type: "query", key: name, value: regexEscape(value) }))
      }),
      destination,
      statusCode: Number(rule.status)
    };
  };
  switch (platform) {
    case "nginx":
      code = valid
        .map((rule) => {
          let to = encodeNonAscii(rule.to).replace(/\$/g, "%24");
          if (rule.query) {
            const uri = `${encodedPart(rule.path)}?${rule.query}`;
            const test = uri.includes("$") ? `~ "^${regexEscape(uri)}$"` : `= "${uri}"`;
            return `if ($request_uri ${test}) { return ${rule.status} ${to}; }`;
          }
          if (!to.includes("?")) to = withQuery(to, "$is_args$args");
          let path = decodedPart(rule.path).replace(/\/{2,}/g, "/");
          if (/[\s"'{};\\]/.test(path)) path = `"${path.replace(/["\\]/g, "\\$&")}"`;
          return `location = ${path} { return ${rule.status} ${to}; }`;
        })
        .join("\n");
      filename = "redirects.nginx.conf";
      break;
    case "netlify":
      code = valid
        .map((rule) => {
          const [path, query] = splitQuery(rule.from);
          return [path, ...(query ? query.split("&") : []), rule.to, rule.status].join("  ");
        })
        .join("\n");
      filename = "_redirects";
      break;
    case "vercel":
      code = JSON.stringify({ redirects: valid.map(routeRedirect) }, null, 2);
      filename = "vercel.json";
      language = "json";
      break;
    case "nextjs":
      code = `// next.config.js\nmodule.exports = {\n  async redirects() {\n    return ${JSON.stringify(
        valid.map(routeRedirect),
        null,
        2
      ).replace(/\n/g, "\n    ")};\n  }\n};`;
      filename = "next.config.js";
      language = "javascript";
      break;
    default:
      code = `RewriteEngine On\n${valid
        .map((rule) => {
          const pattern = regexEscape(
            decodedPart(rule.path)
              .replace(/\/{2,}/g, "/")
              .replace(/^\//, "")
          ).replace(/[\s"]/g, (char) => `\\x{${char.charCodeAt(0).toString(16)}}`);
          let to = encodeNonAscii(rule.to);
          const flags = /[%#]/.test(to) ? ",NE" : "";
          to = to.replace(/[\\%$]/g, "\\$&");
          if (rule.query && !to.includes("?")) to = withQuery(to, "?");
          const condition = rule.query ? `RewriteCond %{QUERY_STRING} ^${regexEscape(rule.query)}$\n` : "";
          return `${condition}RewriteRule ^${pattern}$ ${to} [R=${rule.status},L${flags}]`;
        })
        .join("\n")}`;
      filename = ".htaccess";
  }
  return result({
    code,
    language,
    filename,
    notes,
    empty: !rules.length,
    unusable: Boolean(rules.length) && !valid.length
  });
}

const UNSAFE_IN_LOC = /[^\x21-\x7e]|[\\^`{|}"<>]/;

/** @param {string} char */
function percentEncode(char) {
  return [...new TextEncoder().encode(char)]
    .map((byte) => `%${byte.toString(16).toUpperCase().padStart(2, "0")}`)
    .join("");
}

/** @param {string} value */
function sitemapLoc(value) {
  if (!isAbsoluteUrl(value)) return "";
  const url = new URL(value);
  url.hash = "";
  return url.href.replace(new RegExp(UNSAFE_IN_LOC.source, "gu"), percentEncode);
}

/** @param {ToolValues} values */
export function sitemapXml(values) {
  /** @type {ToolNote[]} */
  const notes = [];
  const urls = lines(values.urls, ADDRESSES, notes);
  const typed = clean(values.lastmod);
  const date = isoDate(typed);
  const lastmod = date && (!date.time || date.zone) ? date.text : "";
  const fault = (/** @type {string} */ url) => listFault(url, /\|/);
  const loc = (/** @type {string} */ url) => (fault(url) ? "" : sitemapLoc(url));
  const skipped = urls.filter((url) => !loc(url));
  const locs = urls.map(loc).filter(Boolean);
  const unique = [...new Set(locs)];
  if (unique.length < locs.length)
    notes.push(
      warn(`Removed ${locs.length - unique.length} duplicate URL${locs.length - unique.length === 1 ? "" : "s"}.`)
    );
  for (const url of skipped.slice(0, 5))
    notes.push(fault(url) ? error(fault(url)) : badAddress(`"${url}"`, url, undefined, ", so it was left out"));
  notes.push(...addressNotes(urls.filter(loc), false));
  if (skipped.length)
    notes.push(
      warn(`${skipped.length} line${skipped.length === 1 ? "" : "s"} skipped. Only full http(s) URLs go in the file.`)
    );
  const unsafe = urls.filter((url) => loc(url) && UNSAFE_IN_LOC.test(url));
  const encoded = unsafe.length;
  if (encoded)
    notes.push(
      (unsafe.some((url) => /\s/.test(url)) ? warn : info)(
        `${encoded} URL${encoded === 1 ? " has" : "s have"} spaces or other unsafe characters, so ${encoded === 1 ? "it is" : "they are"} percent-encoded in the file. Link to the encoded address too.`
      )
    );
  const hosts = new Set(unique.map((url) => new URL(url).host));
  if (hosts.size > 1)
    notes.push(
      error(
        `URLs come from ${hosts.size} hosts (${[...hosts].join(", ")}). A sitemap may only list URLs from its own host.`
      )
    );
  else if (new Set(unique.map((url) => new URL(url).protocol)).size > 1)
    notes.push(error("Use https addresses only, not a mix."));
  if (unique.length > 50000)
    notes.push(error("A sitemap holds at most 50,000 URLs. Split it and add a sitemap index."));
  if (typed && !lastmod) notes.push(error("The last-modified date must look like 2026-10-13, so it was left out."));
  if (!urls.length) notes.push(info("Paste your page URLs, one per line."));
  notes.push(
    info(
      "Google ignores <priority> and <changefreq>, so this file leaves them out. An accurate <lastmod> is what it uses."
    )
  );
  const entries = unique.map(
    (url) =>
      `  <url>\n    <loc>${escapeXml(url)}</loc>${lastmod ? `\n    <lastmod>${escapeXml(lastmod)}</lastmod>` : ""}\n  </url>`
  );
  return result({
    code: `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join("\n")}\n</urlset>\n`,
    language: "xml",
    filename: "sitemap.xml",
    notes,
    empty: !urls.length,
    unusable: Boolean(urls.length) && !unique.length
  });
}

/** @param {ToolValues} values */
export function utmLink(values) {
  const base = clean(values.url);
  const notes = [];
  const params = /** @type {const} */ ([
    ["utm_source", values.source],
    ["utm_medium", values.medium],
    ["utm_campaign", values.campaign],
    ["utm_term", values.term],
    ["utm_content", values.content]
  ]).map(([key, value]) => {
    const bare = unwrap(clean(value)).replace(/^(utm_)?(source|medium|campaign|term|content)\s*[:=]\s*/i, "");
    return [key, values.lowercase === false ? bare : bare.toLowerCase()];
  });
  notes.push(...columnNotes(values.source, values.medium, values.campaign, values.term, values.content));
  if (!isAbsoluteUrl(base)) {
    const fault = addressFault(base, "");
    const need = fault ? `The page address ${fault}.` : "Add the full page address, starting with https://.";
    notes.push(error(need + meant(base)));
    return result({ notes });
  }
  const url = new URL(base);
  notes.push(...addressNotes([base]));
  let pairs = url.search.slice(1).split("&").filter(Boolean);
  /** @param {string} pair */
  const keyOf = (pair) => new URLSearchParams(pair).keys().next().value;
  for (const [key, value] of params) {
    if (!value) continue;
    const others = pairs.filter((pair) => keyOf(pair) !== key);
    if (others.length < pairs.length) notes.push(warn(`The address already had ${key}. It was replaced.`));
    const joined = value.replace(/\s+/g, values.spaces === "underscore" ? "_" : "-");
    pairs = [...others, `${key}=${encodeURIComponent(joined.replace(/\p{Surrogate}/gu, "\uFFFD"))}`];
  }
  url.search = pairs.join("&");
  for (const key of ["utm_source", "utm_medium", "utm_campaign"]) {
    if (!url.searchParams.get(key))
      notes.push(error(`Add ${key.replace("utm_", "the ")}. Analytics needs source, medium and campaign.`));
  }
  if (params.some(([, value]) => /[A-Z]/.test(value)))
    notes.push(info("Analytics treats Email and email as different sources. Lowercase keeps reports clean."));
  notes.push(
    info(
      "Use UTM links only on links from other sites, ads and emails. Tagging your own internal links splits your traffic data."
    )
  );
  return result({ code: url.toString(), language: "text", filename: "", notes });
}

const STOP_WORDS = new Set(
  "a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just let me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with would you your yours yourself yourselves also get got may might must shall us via per s t don't it's i'm you're we're they're isn't aren't wasn't can't won't".split(
    " "
  )
);

/** @param {number} count @param {number} wpm */
function minutes(count, wpm) {
  const total = count / wpm;
  if (total < 1) return count ? "under 1 min" : "0 min";
  return `${Math.round(total)} min`;
}

const SENTENCE_END = /(?<=[。！？｡।॥؟۔])|(?<=[.!?…]["'”’)\]]*)(?=\s)|\n+/u;

/** @param {ToolValues} values */
export function wordCount(values) {
  const text = String(values.text ?? "");
  const list = words(counted(text));
  const sentences = counted(text)
    .split(SENTENCE_END)
    .filter((part) => /[\p{L}\p{N}]/u.test(part)).length;
  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim()).length;
  const longest = list.reduce((max, word) => (word.length > max.length ? word : max), "");
  const average = sentences ? (list.length / sentences).toFixed(1) : "0";
  const notes = [];
  if (list.length && sentences && list.length / sentences > 25)
    notes.push(warn(`Sentences average ${average} words. Under 20 reads more easily.`));
  if (list.length && list.length < 300)
    notes.push(
      info("Pages under about 300 words often struggle to answer a search fully. Length alone does not rank, though.")
    );
  if (!list.length) notes.push(info("Paste the text of a page to count its words."));
  return result({
    empty: !list.length,
    notes,
    preview: {
      kind: "stats",
      rows: [
        { label: "Words", value: list.length.toLocaleString("en-US") },
        { label: "Characters", value: charCount(text).toLocaleString("en-US") },
        { label: "Characters without spaces", value: charCount(text.replace(/\s/g, "")).toLocaleString("en-US") },
        { label: "Sentences", value: String(sentences) },
        { label: "Paragraphs", value: String(paragraphs) },
        { label: "Words per sentence", value: average },
        { label: "Reading time", value: minutes(list.length, AVERAGE_WPM_READING) },
        { label: "Speaking time", value: minutes(list.length, AVERAGE_WPM_SPEAKING) },
        { label: "Longest word", value: longest || "–" }
      ]
    }
  });
}

const KEYWORD_SHOWN_MAX = 60;
export const DENSITY_MIN_WORDS = 80;

/** @param {ToolValues} values */
export function keywordDensity(values) {
  const list = words(counted(values.text));
  const total = list.length;
  const notes = [];
  /** @param {number} size */
  const count = (size) => {
    /** @type {Map<string, number>} */
    const counts = new Map();
    for (let i = 0; i + size <= list.length; i += 1) {
      const gram = list.slice(i, i + size);
      if (
        STOP_WORDS.has(gram[0]) ||
        STOP_WORDS.has(/** @type {string} gram holds size words */ (gram.at(-1))) ||
        gram.every((w) => /^\d+$/.test(w))
      )
        continue;
      const key = gram.join(" ");
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()]
      .filter(([, n]) => size === 1 || n > 1)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 10)
      .map(([phrase, n]) => ({
        phrase,
        count: n,
        density: total ? `${((n * size * 100) / total).toFixed(1)}%` : "0%"
      }));
  };
  const target = clean(values.keyword).normalize("NFC").toLowerCase();
  const tables = [
    { title: "Single words", rows: count(1) },
    { title: "Two-word phrases", rows: count(2) },
    { title: "Three-word phrases", rows: count(3) }
  ];
  let summary = null;
  if (target) {
    const targetWords = words(target);
    let hits = 0;
    for (let i = 0; i + targetWords.length <= list.length; i += 1) {
      if (targetWords.every((w, j) => list[i + j] === w)) hits += 1;
    }
    const density = total ? (hits * targetWords.length * 100) / total : 0;
    const shown =
      [...target].length > KEYWORD_SHOWN_MAX
        ? `${[...target].slice(0, KEYWORD_SHOWN_MAX).join("").trimEnd()}…`
        : target;
    summary = `"${shown}" appears ${hits} time${hits === 1 ? "" : "s"} (${density.toFixed(1)}% of ${total} words).`;
    if (!hits)
      notes.push(
        warn("The keyword never appears. Use it, or the words people really search, where it reads naturally.")
      );
    else if (total < DENSITY_MIN_WORDS)
      notes.push(
        info(
          `The text has ${total} word${total === 1 ? "" : "s"}. Density is only judged from ${DENSITY_MIN_WORDS} words up, because a short sample gives misleading percentages.`
        )
      );
    else if (density > 3)
      notes.push(
        warn(`The keyword makes up ${density.toFixed(1)}% of the text. Above about 3% often reads as stuffed.`)
      );
  }
  if (!total) notes.push(info("Paste the text of a page to see which words and phrases it repeats."));
  notes.push(
    info(
      "There is no ideal density. Google ranks pages that answer the search well, not pages that repeat a word a set number of times."
    )
  );
  return result({ notes, preview: { kind: "tables", summary, tables, total }, empty: !total });
}

/** @param {string} typed */
function domainEntry(typed) {
  if (/\s/.test(typed)) return "";
  try {
    const { hostname } = new URL(/^https?:\/\//i.test(typed) ? typed : `http://${typed.replace(/^\*\./, "")}`);
    const host = hostname.replace(/^www\./, "").replace(/\.$/, "");
    return /^([a-z0-9_-]+\.)+[a-z][a-z0-9-]+$/.test(host) ? `domain:${host}` : "";
  } catch {
    return "";
  }
}

/** @param {ToolValues} values */
export function disavow(values) {
  /** @type {ToolNote[]} */
  const notes = [];
  const typedLines = lines(values.entries, DISAVOWED, notes);
  const empty = !typedLines.length;
  const out = [];
  const seen = new Set();
  for (const line of typedLines) {
    const asDomain = /^domain:/i.test(line);
    const typed = asDomain ? line.slice(7).trim() : line;
    const url = !asDomain && isAbsoluteUrl(typed);
    const fault = listFault(typed);
    let entry = "";
    if (url && !fault) entry = values.mode === "domain" ? domainEntry(typed) : typed;
    else if (asDomain || !/[/?#@]/.test(typed)) entry = domainEntry(typed);
    if (!entry) {
      notes.push(
        fault
          ? error(fault)
          : error(
              `"${line}" is not a URL or domain, so it was left out.${/[\s,;|]/.test(line) ? " Write one per line." : meant(typed)}`
            )
      );
      continue;
    }
    if (seen.has(entry)) continue;
    seen.add(entry);
    out.push(entry);
    notes.push(...addressNotes([entry.replace(/^domain:/, "https://")], false));
  }
  const comment = clean(values.note);
  if (empty) notes.push(info("Paste the links or domains to disavow, one per line."));
  notes.push(
    warn(
      "Google says most sites never need a disavow file and it can hurt if used wrongly. Use it only for links you were paid for or warned about."
    )
  );
  return result({
    code: `${comment ? `# ${comment.replace(/\n/g, " ")}\n` : ""}${out.join("\n")}\n`,
    language: "text",
    filename: "disavow.txt",
    notes,
    empty,
    unusable: !empty && !out.length
  });
}
