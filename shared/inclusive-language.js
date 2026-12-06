const RULES = [
  ["the elderly", "age", "avoid", "older people"],
  ["senior citizens?", "age", "consider", "older people"],
  ["(?:wheelchair[- ]bound|confined to a wheelchair)", "disability", "avoid", "wheelchair user"],
  ["(?:the disabled|the handicapped)", "disability", "avoid", "disabled people"],
  ["handicapped", "disability", "avoid", "disabled"],
  ["retard(?:ed)?", "disability", "avoid", "slow, behind"],
  ["(?:suffers|suffering|suffer) from", "disability", "consider", "has, lives with"],
  ["afflicted (?:with|by)", "disability", "consider", "has, lives with"],
  ["(?:crazy|insane)", "disability", "consider", "wild, surprising, intense"],
  ["lame", "disability", "consider", "weak, dull"],
  ["(?:so|very|a bit) ocd", "disability", "consider", "particular, precise"],
  ["tone[- ]deaf", "disability", "consider", "out of touch"],
  ["falls? on deaf ears", "disability", "consider", "is ignored"],
  ["blind spot", "disability", "consider", "gap, oversight"],
  ["sanity check", "disability", "consider", "quick check"],
  ["dummy (?:value|data|text)", "disability", "consider", "placeholder"],
  ["mankind", "gender", "consider", "humanity, people"],
  ["manpower", "gender", "consider", "workforce, staff"],
  ["man-?made", "gender", "consider", "artificial, synthetic"],
  ["man[- ]hours?", "gender", "consider", "work hours"],
  ["chairm[ae]n", "gender", "consider", "chair, chairperson"],
  ["(?:sales|business|fire|police|spokes|middle)m[ae]n", "gender", "consider", "a gender-neutral title"],
  ["(?:hey|you) guys", "gender", "consider", "everyone, all"],
  ["transgendered", "gender", "avoid", "transgender"],
  ["sex change", "gender", "avoid", "gender-affirming care"],
  ["preferred pronouns", "gender", "consider", "pronouns"],
  ["homosexuals?", "orientation", "consider", "gay, lesbian or bisexual people"],
  ["(?:illegal immigrants?|illegal aliens?)", "origin", "avoid", "undocumented immigrants"],
  ["third[- ]world countr(?:y|ies)", "origin", "consider", "lower-income countries"],
  ["gypp?ed", "origin", "avoid", "cheated, overcharged"],
  ["spirit animal", "origin", "consider", "favorite, role model"],
  ["(?:off the reservation|powwow)", "origin", "consider", "meeting, out of line"],
  ["black ?list(?:ed|s|ing)?", "other", "consider", "blocklist"],
  ["white ?list(?:ed|s|ing)?", "other", "consider", "allowlist"],
  ["master/slave|slave (?:server|node|database)", "other", "consider", "primary/replica"],
  ["grandfathered", "other", "consider", "exempt, legacy"],
  ["the poor(?=[.,;:!?]| (?:are|have|who|and|in|of|get)\\b)", "income", "consider", "people with low incomes"],
  ["low[- ]class", "income", "consider", "cheap, poor quality"]
].map(([pattern, category, level, instead]) => ({
  pattern: new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "giu"),
  category,
  level,
  instead
}));

export const INCLUSIVE_CATEGORIES = {
  age: "Age",
  disability: "Disability",
  gender: "Gender",
  orientation: "Sexual orientation",
  origin: "Race, ethnicity and origin",
  income: "Income",
  other: "Other"
};

export function inclusiveLanguage(text = "") {
  const source = String(text || "");
  const found = new Map();
  for (const rule of RULES) {
    for (const match of source.matchAll(rule.pattern)) {
      const phrase = match[0].toLowerCase();
      const entry = found.get(phrase) || {
        phrase,
        category: rule.category,
        level: rule.level,
        instead: rule.instead,
        count: 0,
        example: source
          .slice(Math.max(0, match.index - 60), match.index + match[0].length + 60)
          .replace(/\s+/g, " ")
          .trim()
      };
      entry.count += 1;
      found.set(phrase, entry);
    }
  }
  return [...found.values()]
    .sort((a, b) => Number(b.level === "avoid") - Number(a.level === "avoid") || b.count - a.count)
    .slice(0, 30);
}
