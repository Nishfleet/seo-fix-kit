import { zipFiles } from "./zip.js";

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MAX_ROWS = 100_000;
const MAX_CELL = 32_000;

const xml = (value) =>
  String(value)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

export function columnName(index) {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  return name;
}

export function sheetNames(names = []) {
  const used = new Set();
  return names.map((raw, index) => {
    const base =
      String(raw ?? "")
        .replace(/[[\]:*?/\\]+/g, " ")
        .replace(/^'+|'+$/g, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 31)
        .trim() || `Sheet ${index + 1}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) name = `${base.slice(0, 31 - String(n).length - 1)} ${n}`;
    used.add(name.toLowerCase());
    return name;
  });
}

function cellXml(value, ref, header) {
  if (value === null || value === undefined || value === "") return "";
  const style = header ? ' s="1"' : "";
  if (typeof value === "number" && Number.isFinite(value)) return `<c r="${ref}"${style}><v>${value}</v></c>`;
  if (typeof value === "boolean") return `<c r="${ref}" t="b"${style}><v>${value ? 1 : 0}</v></c>`;
  const text = (Array.isArray(value) ? value.join(" | ") : String(value)).slice(0, MAX_CELL);
  return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
}

const cellText = (value) =>
  value === null || value === undefined ? "" : Array.isArray(value) ? value.join(" | ") : String(value);

export function columnWidths(rows = [], { min = 8, max = 60, sample = 500 } = {}) {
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

function filterRange(rows = []) {
  const kept = rows.slice(0, MAX_ROWS);
  const lastColumn = Math.max(0, ...kept.map((row) => (Array.isArray(row) ? row.length : 0)));
  return kept.length > 1 && lastColumn ? `$A$1:$${columnName(lastColumn - 1)}$${kept.length}` : "";
}

function sheetXml(rows = []) {
  const kept = rows.slice(0, MAX_ROWS);
  const widths = columnWidths(kept);
  const cols = widths.length
    ? `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join("")}</cols>`
    : "";
  const range = filterRange(rows);
  const filter = range ? `<autoFilter ref="${range.replace(/\$/g, "")}"/>` : "";
  const body = kept
    .map(
      (row, r) =>
        `<row r="${r + 1}">${(Array.isArray(row) ? row : [])
          .map((value, c) => cellXml(value, `${columnName(c)}${r + 1}`, r === 0))
          .join("")}</row>`
    )
    .join("");
  const frozen =
    rows.length > 1
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${frozen}${cols}<sheetData>${body}</sheetData>${filter}</worksheet>`;
}

function definedNames(list, names) {
  const filters = list
    .map((sheet, index) => ({ index, range: filterRange(sheet.rows) }))
    .filter((entry) => entry.range)
    .map(
      ({ index, range }) =>
        `<definedName name="_xlnm._FilterDatabase" localSheetId="${index}" hidden="1">'${xml(names[index].replace(/'/g, "''"))}'!${range}</definedName>`
    );
  return filters.length ? `<definedNames>${filters.join("")}</definedNames>` : "";
}

export function xlsxWorkbook(sheets = [], date = new Date()) {
  const list = sheets.length ? sheets : [{ name: "Sheet 1", rows: [] }];
  const names = sheetNames(list.map((sheet) => sheet.name));
  const ns = "http://schemas.openxmlformats.org";
  const files = [
    {
      path: "[Content_Types].xml",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${list
        .map(
          (_, index) =>
            `<Override PartName="/xl/worksheets/sheet${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
        )
        .join("")}</Types>`
    },
    {
      path: "_rels/.rels",
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
    },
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
      content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="${ns}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
    },
    ...list.map((sheet, index) => ({ path: `xl/worksheets/sheet${index + 1}.xml`, content: sheetXml(sheet.rows) }))
  ];
  return zipFiles(files, date);
}
