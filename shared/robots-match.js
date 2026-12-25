/** @param {string | null | undefined} rulePath @param {string} path */
export function robotsRuleMatches(rulePath, path) {
  if (!rulePath) return false;
  const target = String(path);
  const anchored = rulePath.endsWith("$");
  const pieces = (anchored ? rulePath.slice(0, -1) : rulePath).split("*");
  const first = pieces[0];
  if (!target.startsWith(first)) return false;
  if (pieces.length === 1) return !anchored || target.length === first.length;
  const last = pieces[pieces.length - 1];
  let at = first.length;
  for (let i = 1; i < pieces.length - 1; i += 1) {
    if (!pieces[i]) continue;
    const found = target.indexOf(pieces[i], at);
    if (found < 0) return false;
    at = found + pieces[i].length;
  }
  if (!anchored) return target.indexOf(last, at) >= 0;
  return target.length - last.length >= at && target.endsWith(last);
}
