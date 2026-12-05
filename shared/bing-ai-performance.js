export const MAX_BING_EXPORT_BYTES = 5_000_000;

function parseCsv(text = "") {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  const input = String(text).replace(/^\uFEFF/, "");
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === "," || char === "\t" || char === ";") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[index + 1] === "\n") index += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((value) => value.trim()));
}

const number = (value) => Number(String(value || "").replace(/[^0-9.-]/g, "")) || 0;
const findColumn = (header, patterns) => header.findIndex((name) => patterns.some((pattern) => pattern.test(name)));

export function analyzeBingAiPerformance(text = "", { host = "" } = {}) {
  const rows = parseCsv(text);
  if (rows.length < 2) return { status: "empty" };
  const header = rows[0].map((name) => name.trim().toLowerCase());
  const citationsAt = findColumn(header, [/citation/, /^count$/, /mentions?/]);
  const queryAt = findColumn(header, [/grounding/, /quer/, /prompt/]);
  const pageAt = findColumn(header, [/^url$/, /page/, /^link/]);
  const dateAt = findColumn(header, [/^date$/, /day/]);
  const intentAt = findColumn(header, [/intent/]);
  const topicAt = findColumn(header, [/topic/]);
  if (citationsAt === -1 || (queryAt === -1 && pageAt === -1 && dateAt === -1))
    return { status: "unrecognized", header };
  const queries = new Map();
  const pages = new Map();
  const days = new Map();
  const intents = new Map();
  const topics = new Map();
  let total = 0;
  const add = (map, key, citations) => key && map.set(key, (map.get(key) || 0) + citations);
  for (const cells of rows.slice(1)) {
    const citations = number(cells[citationsAt]);
    if (!citations) continue;
    total += citations;
    if (queryAt !== -1) add(queries, cells[queryAt].trim().toLowerCase(), citations);
    if (pageAt !== -1) add(pages, cells[pageAt].trim(), citations);
    if (dateAt !== -1) add(days, cells[dateAt].trim(), citations);
    if (intentAt !== -1) add(intents, cells[intentAt].trim(), citations);
    if (topicAt !== -1) add(topics, cells[topicAt].trim(), citations);
  }
  const top = (map, limit = 20) =>
    [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([key, citations]) => ({ key, citations }));
  const wanted = String(host || "")
    .replace(/^www\./, "")
    .toLowerCase();
  const offSite = wanted
    ? [...pages.keys()].filter((url) => {
        try {
          return new URL(url).hostname.replace(/^www\./, "").toLowerCase() !== wanted;
        } catch {
          return false;
        }
      }).length
    : 0;
  return {
    status: total ? "ready" : "empty",
    source: "bing-webmaster-ai-performance",
    totalCitations: total,
    rows: rows.length - 1,
    queries: top(queries),
    queryCount: queries.size,
    pages: top(pages),
    pageCount: pages.size,
    daily: [...days.entries()].map(([day, citations]) => ({ day, citations })).slice(-120),
    intents: top(intents, 10),
    topics: top(topics, 10),
    offSitePages: offSite
  };
}
