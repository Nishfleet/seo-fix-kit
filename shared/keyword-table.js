export const KEYWORD_SORTS = Object.freeze({
  keyword: (row) => String(row.keyword || "").toLowerCase(),
  monthly: (row) => row.monthly,
  difficulty: (row) => row.difficulty,
  cpc: (row) => row.cpc,
  position: (row) => row.position,
  yourPosition: (row) => row.yourPosition,
  impressions: (row) => row.searchConsole?.impressions
});

const words = (value) =>
  String(value || "")
    .toLowerCase()
    .split(/[,\n]+/)
    .map((word) => word.trim())
    .filter(Boolean);

const numberOrNull = (value) => {
  if (value === "" || value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

export function filterKeywordRows(rows = [], filters = {}) {
  const include = words(filters.include);
  const exclude = words(filters.exclude);
  const minVolume = numberOrNull(filters.minVolume);
  const maxDifficulty = numberOrNull(filters.maxDifficulty);
  const intent = String(filters.intent || "");
  return rows.filter((row) => {
    const keyword = String(row.keyword || "").toLowerCase();
    if (include.length && !include.every((word) => keyword.includes(word))) return false;
    if (exclude.some((word) => keyword.includes(word))) return false;
    if (minVolume !== null && !(Number(row.monthly) >= minVolume)) return false;
    if (
      maxDifficulty !== null &&
      !(row.difficulty !== null && row.difficulty !== undefined && row.difficulty <= maxDifficulty)
    )
      return false;
    if (intent && row.intent !== intent) return false;
    return true;
  });
}

export function sortKeywordRows(rows = [], key = "", direction = "desc") {
  const pick = KEYWORD_SORTS[key];
  if (!pick) return rows;
  const sign = direction === "asc" ? 1 : -1;
  return rows
    .map((row, index) => ({ row, index, value: pick(row) }))
    .sort((a, b) => {
      const missingA = a.value === null || a.value === undefined || a.value === "";
      const missingB = b.value === null || b.value === undefined || b.value === "";
      if (missingA !== missingB) return missingA ? 1 : -1;
      if (missingA || a.value === b.value) return a.index - b.index;
      return (a.value < b.value ? -1 : 1) * sign;
    })
    .map(({ row }) => row);
}

export const defaultDirection = (key) =>
  ["keyword", "difficulty", "position", "yourPosition"].includes(key) ? "asc" : "desc";
