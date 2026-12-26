import { zipFiles } from "./zip.js";

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_ROWS = 100_000;
const MAX_CELL = 32_000;
const MAX_LINKS = 65_000;
const MAX_LINK_LENGTH = 2_000;
const WRAP_OVER = 60;
const LINK_WIDTH = 110;
const STYLE = { header: 1, wrap: 2, link: 3, body: 4, number: 5 };
const LINK = /^https?:\/\/[^\s"<>]+$/i;

/** @param {unknown} value */
const xml = (value) =>
  String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** @param {string} text @param {number} max */
const clip = (text, max) => text.slice(0, max).replace(/[\ud800-\udbff]$/, "");

/** @param {string} text */
const literal = (text) => text.replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_");

/** @param {number} index zero-based column index */
export function columnName(index) {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

const SHEET_NAME_MAX = 31;

/** @param {string} text
 * @param {number} max
 * @returns {string}
 */
function fitSheetName(text, max) {
  if (text.length <= max) return text;
  const room = clip(text, max - 1);
  const space = room.lastIndexOf(" ");
  const cut = (space >= max / 2 ? room.slice(0, space) : room).replace(/[\s,;.:–—-]+$/, "");
  return `${cut}…`;
}

/** @param {unknown[]} [names] */
export function sheetNames(names = []) {
  /** @type {Set<string>} */
  const used = new Set();
  return names.map((raw, index) => {
    const clean = String(raw ?? "")
      .replace(/[[\]:*?/\\]+/g, " ")
      .replace(/\s+/g, " ")
      .replace(/^[' ]+|[' ]+$/g, "");
    const base = fitSheetName(clean, SHEET_NAME_MAX) || `Sheet ${index + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n += 1)
      name = `${fitSheetName(clean || base, SHEET_NAME_MAX - String(n).length - 1)} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}

/** @param {unknown} value */
export const isLinkCell = (value) => typeof value === "string" && value.length <= MAX_LINK_LENGTH && LINK.test(value);

/** @param {unknown} value @param {string} ref @param {number} [styleId] */
function cellXml(value, ref, styleId = 0) {
  if (value === null || value === undefined || value === "" || (typeof value === "number" && !Number.isFinite(value)))
    return "";
  const style = styleId ? ` s="${styleId}"` : "";
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${style}><v>${value}</v></c>`;
  if (typeof value === "boolean") return `<c r="${ref}" t="b"${style}><v>${value ? 1 : 0}</v></c>`;
  const text = clip(Array.isArray(value) ? value.join(" | ") : String(value), MAX_CELL);
  return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(literal(text))}</t></is></c>`;
}

/** @param {unknown} value */
const cellText = (value) =>
  value === null || value === undefined ? "" : Array.isArray(value) ? value.join(" | ") : String(value);

/** @param {unknown[][]} [rows] @param {{ min?: number, max?: number, sample?: number }} [options] */
export function columnWidths(rows = [], { min = 8, max = 60, sample = 500 } = {}) {
  /** @type {number[]} */
  const widths = [];
  for (const row of rows.slice(0, sample)) {
    (Array.isArray(row) ? row : []).forEach((value, index) => {
      const longest = Math.max(
        0,
        ...cellText(value)
          .split(/\r?\n/)
          .map((line) => line.length)
      );
      widths[index] = Math.max(widths[index] || 0, longest);
    });
  }
  return Array.from(widths, (width = 0) => Math.min(max, Math.max(min, width + 2)));
}

/** @param {unknown[][]} rows the header row, then the body @returns {number[]} column widths that fit the body's values, a link column's whole URLs (up to LINK_WIDTH) and the header in at most two lines, since the header wraps */
function sheetWidths(rows = []) {
  const [header = [], ...body] = rows.map((row) => (Array.isArray(row) ? row : []));
  if (!body.length) return columnWidths(rows);
  const values = columnWidths(body);
  const whole = columnWidths(body, { max: Infinity });
  return Array.from({ length: Math.max(values.length, header.length) }, (_, column) => {
    const title = cellText(header[column]).trim();
    const word = Math.max(0, ...title.split(/\s+/).map((part) => part.length));
    const titleWidth = Math.min(title.length, Math.max(word, Math.ceil(title.length / 2))) + 2;
    const cells = body.map((row) => row[column]).filter((value) => cellText(value) !== "");
    const links = cells.length > 0 && cells.every(isLinkCell);
    const valueWidth = links ? Math.min(LINK_WIDTH, whole[column] || 0) : values[column] || 0;
    return Math.max(8, valueWidth, Math.min(links ? LINK_WIDTH : 60, titleWidth));
  });
}

/** @param {unknown[][]} [rows] */
function filterRange(rows = []) {
  const kept = rows.slice(0, MAX_ROWS);
  const lastColumn = Math.max(0, ...kept.map((row) => (Array.isArray(row) ? row.length : 0)));
  return kept.length > 1 && lastColumn ? `$A$1:$${columnName(lastColumn - 1)}$${kept.length}` : "";
}

/** @param {unknown[][]} [rows] */
function sheetXml(rows = []) {
  const kept = rows.slice(0, MAX_ROWS);
  const widths = sheetWidths(kept);
  const wrap = columnWidths(kept, { max: Infinity }).map((width) => width > WRAP_OVER);
  /** @type {{ ref: string, target: string }[]} */
  const links = [];
  /** @param {unknown} value @param {number} r @param {number} c */
  const style = (value, r, c) => {
    if (r === 0) return STYLE.header;
    if (links.length < MAX_LINKS && isLinkCell(value)) {
      links.push({ ref: `${columnName(c)}${r + 1}`, target: String(value) });
      return STYLE.link;
    }
    if (typeof value === "number") return STYLE.number;
    return wrap[c] ? STYLE.wrap : STYLE.body;
  };
  const cols = widths.length
    ? `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>`
    : "";
  const range = filterRange(rows);
  const filter = range ? `<autoFilter ref="${range.replace(/\$/g, "")}"/>` : "";
  const body = kept
    .map(
      (row, r) =>
        `<row r="${r + 1}">${(Array.isArray(row) ? row : [])
          .map((value, c) => cellXml(value, `${columnName(c)}${r + 1}`, style(value, r, c)))
          .join("")}</row>`
    )
    .join("");
  const frozen =
    rows.length > 1
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : "";
  const hyperlinks = links.length
    ? `<hyperlinks>${links.map((link, index) => `<hyperlink ref="${link.ref}" r:id="rId${index + 1}"/>`).join("")}</hyperlinks>`
    : "";
  const print =
    '<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>';
  return {
    links,
    content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${frozen}${cols}<sheetData>${body}</sheetData>${filter}${hyperlinks}${print}</worksheet>`
  };
}

/** @param {{ ref: string, target: string }[]} links @param {string} ns */
function sheetRels(links, ns) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships">${links
    .map(
      (link, index) =>
        `<Relationship Id="rId${index + 1}" Type="${ns}/officeDocument/2006/relationships/hyperlink" Target="${xml(link.target)}" TargetMode="External"/>`
    )
    .join("")}</Relationships>`;
}

/** @param {string} title @param {Date} date */
function coreXml(title, date) {
  const stamp = (Number.isNaN(date.getTime()) ? new Date(0) : date).toISOString().replace(/\.\d{3}Z$/, "Z");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">${title ? `<dc:title>${xml(title)}</dc:title>` : ""}<dc:creator>SEO Fix Kit</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${stamp}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${stamp}</dcterms:modified></cp:coreProperties>`;
}

/** @param {{ rows?: unknown[][] }[]} list @param {string[]} names */
function definedNames(list, names) {
  /** @param {number} index */
  const quoted = (index) => `'${xml(names[index].replace(/'/g, "''"))}'`;
  const filters = list
    .map((sheet, index) => ({ index, range: filterRange(sheet.rows) }))
    .filter((entry) => entry.range)
    .map(
      ({ index, range }) =>
        `<definedName name="_xlnm._FilterDatabase" localSheetId="${index}" hidden="1">${quoted(index)}!${range}</definedName>`
    );
  const titles = list
    .map((sheet, index) => ({ index, rows: sheet.rows || [] }))
    .filter((entry) => entry.rows.length > 1)
    .map(
      ({ index }) =>
        `<definedName name="_xlnm.Print_Titles" localSheetId="${index}">${quoted(index)}!$1:$1</definedName>`
    );
  const all = [...filters, ...titles];
  return all.length ? `<definedNames>${all.join("")}</definedNames>` : "";
}

/** @param {{ name?: string, rows?: unknown[][] }[]} [sheets] @param {Date} [date] @param {{ title?: string }} [options] */
export function xlsxWorkbook(sheets = [], date = new Date(), { title = "" } = {}) {
  const list = sheets.length ? sheets : [{ name: "Sheet 1", rows: [] }];
  const names = sheetNames(list.map((sheet) => sheet.name));
  const ns = "http://schemas.openxmlformats.org";
  const sheetsXml = list.map((sheet) => sheetXml(sheet.rows));
  const files = [
    {
      path: "[Content_Types].xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${list
        .map(
          (_, index) =>
            `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
        )
        .join("")}</Types>`
    },
    {
      path: "_rels/.rels",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="${ns}/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`
    },
    { path: "docProps/core.xml", content: coreXml(title, date) },
    {
      path: "xl/workbook.xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${names
        .map((name, index) => `<sheet name="${xml(name)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
        .join("")}</sheets>${definedNames(list, names)}</workbook>`
    },
    {
      path: "xl/_rels/workbook.xml.rels",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships">${list
        .map(
          (_, index) =>
            `<Relationship Id="rId${index + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${index + 1}.xml"/>`
        )
        .join(
          ""
        )}<Relationship Id="rId${list.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
    },
    {
      path: "xl/styles.xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><u/><sz val="11"/><color rgb="FF0563C1"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF1EFEA"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="6"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
    },
    ...sheetsXml.map((sheet, index) => ({ path: `xl/worksheets/sheet${index + 1}.xml`, content: sheet.content })),
    ...sheetsXml
      .map((sheet, index) => ({ sheet, index }))
      .filter(({ sheet }) => sheet.links.length)
      .map(({ sheet, index }) => ({
        path: `xl/worksheets/_rels/sheet${index + 1}.xml.rels`,
        content: sheetRels(sheet.links, ns)
      }))
  ];
  return zipFiles(files, date);
}
