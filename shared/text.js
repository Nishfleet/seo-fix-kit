/** @param {unknown} input @param {number} [maxLength] @returns {string} */
export function cleanText(input, maxLength = 500) {
  return String(input || "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/** @param {unknown} input @param {number} [maxLength] @returns {string} the cleaned text, cut at the last whole word within maxLength with "…" added when it was longer */
export function clipAtWord(input, maxLength = 160) {
  const text = cleanText(input, Number.MAX_SAFE_INTEGER);
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  const space = cut.lastIndexOf(" ");
  const kept = space > maxLength * 0.6 ? cut.slice(0, space) : cut;
  return `${kept.replace(/[\s,;:.\-–—|·•]+$/, "")}…`;
}

/** @param {unknown} value @param {string} [fallback] @param {number} [maxLength] @returns {string} */
export function slug(value, fallback = "", maxLength = 80) {
  return (
    String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, maxLength) || fallback
  );
}

/** @param {unknown} value @returns {string} */
export function signed(value) {
  const number = Number(value || 0);
  return number > 0 ? `+${number}` : String(number);
}

/** @param {number} count @param {string} one @param {string} [many] @returns {string} */
export function plural(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}

/** @param {unknown} value @returns {number} */
export function numberOrZero(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

/** @param {unknown} value @returns {number} */
export function positiveNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

/** @param {unknown} severity @returns {number} */
export function severityRank(severity) {
  return /** @type {Record<string, number>} */ ({ critical: 0, warning: 1, notice: 2, good: 3 })[String(severity)] ?? 4;
}

/** @param {string} [line] @returns {string[]} */
export function splitDelimitedLine(line = "") {
  const delimiter = line.includes("\t") ? "\t" : ",";
  const cells = [];
  let current = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === '"' && line[index + 1] === '"') {
      current += '"';
      index += 1;
      continue;
    }
    if (char === '"') {
      quoted = !quoted;
      continue;
    }
    if (char === delimiter && !quoted) {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

/** @param {unknown} value @returns {string} */
export function csvCell(value) {
  const raw = String(value ?? "").replace(/\r?\n/g, " ");
  const text = typeof value === "string" && /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** @param {unknown[][]} rows @returns {string} */
export function csv(rows) {
  return `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
}
