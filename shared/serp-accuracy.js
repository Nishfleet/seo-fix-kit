export const ACCURACY_TARGETS = Object.freeze({ keywords: 200, position: 0.95, overview: 0.9 });

const ratio = (hits, total) => (total ? Number((hits / total).toFixed(4)) : 0);

function positions(organic) {
  const map = new Map();
  for (const row of Array.isArray(organic) ? organic : []) {
    if (row?.domain && !map.has(row.domain)) map.set(row.domain, Number(row.position) || 0);
  }
  return map;
}

export function compareSerp(reference, candidate, { tolerance = 1 } = {}) {
  const want = positions(reference?.organic);
  const got = positions(candidate?.organic);
  let matched = 0;
  for (const [domain, position] of want) {
    const other = got.get(domain);
    if (other && Math.abs(other - position) <= tolerance) matched += 1;
  }
  return {
    domains: want.size,
    matched,
    overview: Boolean(reference?.aiOverview?.shown) === Boolean(candidate?.aiOverview?.shown)
  };
}

export function accuracyReport(pairs, targets = ACCURACY_TARGETS) {
  const rows = (Array.isArray(pairs) ? pairs : []).filter((pair) => pair?.reference && pair?.candidate);
  const compared = rows.map((pair) => ({ keyword: pair.keyword, ...compareSerp(pair.reference, pair.candidate) }));
  const domains = compared.reduce((sum, row) => sum + row.domains, 0);
  const matched = compared.reduce((sum, row) => sum + row.matched, 0);
  const position = ratio(matched, domains);
  const overview = ratio(compared.filter((row) => row.overview).length, compared.length);
  const enough = compared.length >= targets.keywords;
  return {
    keywords: compared.length,
    position,
    overview,
    passed: enough && position >= targets.position && overview >= targets.overview,
    misses: compared.filter((row) => !row.overview || row.matched < row.domains).slice(0, 50)
  };
}
