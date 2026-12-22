export function scoreTone(score) {
  if (score === null || score === undefined || score === "") return "";
  const value = Number(score);
  if (!Number.isFinite(value)) return "";
  return value >= 80 ? "good" : value >= 50 ? "warn" : "bad";
}

export function scoreClass(score, base = "") {
  const tone = scoreTone(score);
  return [base, tone && `score-tone ${tone}`].filter(Boolean).join(" ");
}
