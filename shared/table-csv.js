export const FORMULA_START = /^[=+\-@\t\r\n\uff1d\uff0b\uff0d\uff20]/;

/** @param {unknown} value @returns {string} */
export function safeCell(value) {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  const text = Array.isArray(value) ? value.join(" | ") : String(value);
  return FORMULA_START.test(text) ? `'${text}` : text;
}

/** @param {unknown} value @returns {string} */
export function csvCell(value) {
  const text = safeCell(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** @param {unknown} value @returns {string} */
export function tsvCell(value) {
  return safeCell(value).replace(/[\t\r\n]+/g, " ");
}

/** @param {unknown[][]} rows @returns {string} */
export function tableCsv(rows = []) {
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}\r\n`;
}

/** @param {unknown[][]} rows @returns {string} */
export function tableTsv(rows = []) {
  return rows.map((row) => row.map(tsvCell).join("\t")).join("\n");
}

/** @param {...unknown} parts @returns {string} */
export function tableFilename(...parts) {
  const stem = parts
    .filter(Boolean)
    .map((part) =>
      String(part)
        .replace(/^https?:\/\//i, "")
        .replace(/[^a-z0-9.]+/gi, "-")
        .replace(/^-+|-+$/g, "")
    )
    .filter(Boolean)
    .join("-")
    .toLowerCase()
    .slice(0, 80);
  return `${stem || "table"}.csv`;
}

/** @param {{ host?: string, what: string, date?: string, ext: string }} parts @returns {string} */
export function reportExportFilename({ host = "", what, date = "", ext }) {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(String(date || ""))?.[0] || "";
  const site = String(host || "")
    .toLowerCase()
    .replace(/^www\./, "");
  return tableFilename(site || "report", what, day).replace(/\.csv$/, `.${ext}`);
}
