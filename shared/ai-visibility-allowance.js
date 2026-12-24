/** @description What one tracked site's checks cost a month from the data allowance, from the questions, engines and
 * repeats chosen and the measured cost of an answer on each engine. A run is capped at the plan's answer cap, so the
 * cost is scaled down to the cap when the choices ask for more.
 * @param {{ prompts: number, engines: string[], repeats?: number, perAnswer?: Record<string, number>, runsPerMonth?: number, cap?: number }} input
 * @returns {{ usd: number, answersPerRun: number }} */
export function siteMonthlyCost({
  prompts,
  engines,
  repeats = 1,
  perAnswer = {},
  runsPerMonth = 30 / 7,
  cap = Infinity
}) {
  const asks = Math.max(0, prompts) * Math.max(1, repeats);
  const wanted = asks * engines.length;
  const answersPerRun = Math.min(wanted, cap);
  const perRun = engines.reduce((sum, engine) => sum + asks * (Number(perAnswer[engine]) || 0), 0);
  const scaled = wanted > 0 ? perRun * (answersPerRun / wanted) : 0;
  return { usd: Math.round(scaled * runsPerMonth * 100) / 100, answersPerRun };
}

/** @param {number} usd one site's monthly cost @param {number | null} allowanceUsd the plan's monthly data allowance
 * @returns {{ share: number, sitesThatFit: number, over: boolean } | null} */
export function allowanceCoverage(usd, allowanceUsd) {
  if (!Number.isFinite(allowanceUsd) || !allowanceUsd || !(usd > 0)) return null;
  return {
    share: Math.round((usd / allowanceUsd) * 100),
    sitesThatFit: Math.floor(allowanceUsd / usd),
    over: usd > allowanceUsd
  };
}
