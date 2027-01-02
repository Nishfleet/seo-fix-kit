/** @returns the matcher every public find box uses. Each typed word must start a word in the text, in any order,
 * allowing for plurals, -ing and -ation endings, and words written joined, hyphened or apart; `whole` allows only whole
 * words and plurals. `pick` chooses which entries of a list to show: a name match counts first, then the rest of an
 * entry (whole words only while a name matches), and its group's words only when nothing else matches. Self-contained,
 * so a page can inline it as source text.
 */
export function finder() {
  const small = new Set(
    "a an and are as at be by can for from in is it its no not of on or so the to use we with you".split(" ")
  );
  const filler = new Set("a an and can do for free get how i me my of the to tool tools".split(" "));
  const odd = /** @type {Record<string, string>} */ ({
    indices: "index",
    analyses: "analysis",
    criteria: "criterion",
    statuses: "status",
    aliases: "alias",
    menus: "menu",
    skus: "sku"
  });
  const fold = (/** @type {string} */ value) =>
    value
      .toLowerCase()
      .replace(/['‘’‚‛ʼ′]/g, "")
      .replace(/colour/g, "color")
      .replace(/(optim|local|canonical|personal|organ|custom|priorit|summar|categor)is/g, "$1iz");

  const singulars = (/** @type {string} */ word) => {
    if (/\d(?:xx)?s$/.test(word)) return [word, word.slice(0, -1)];
    const end = /[a-z]*$/.exec(word)?.[0] || "";
    let ones = /** @type {string[]} */ ([]);
    if (Object.hasOwn(odd, end)) ones = [odd[end]];
    else if (/^(?:news|https|analytics|this|its|was|has|does|yes|axis|cms|sms|aws|dns|ios)$|sis$/.test(end)) ones = [];
    else if (end.length > 4 && end.endsWith("ies")) ones = [`${end.slice(0, -3)}y`, end.slice(0, -1)];
    else if (end.length > 4 && /(?:ss|x|z|ch|sh)es$/.test(end)) ones = [end.slice(0, -2), end.slice(0, -1)];
    else if (end.length > 2 && /[^su]s$/.test(end)) ones = [end.slice(0, -1)];
    return [word, ...ones.map((one) => word.slice(0, word.length - end.length) + one)];
  };

  const known = /** @type {Map<string, Set<string>>} */ (new Map());
  const forms = (/** @type {string} */ word) => {
    let all = known.get(word);
    if (all) return all;
    all = new Set(singulars(word));
    for (const one of [...all]) {
      if (/^headings?$/.test(one)) continue;
      for (const ending of [/izations?$/, /ations?$/, /(?<=[st])ions?$/, /(?<=at)ors?$/, /ings?$/, /ed$/]) {
        const base = one.replace(ending, "");
        if (base === one || base.length < 3) continue;
        all.add(base).add(`${base}e`);
        if (/([b-df-hj-np-tv-z])\1$/.test(base)) all.add(base.slice(0, -1));
      }
    }
    known.set(word, all);
    return all;
  };
  const alike = (/** @type {string} */ a, /** @type {string} */ b) => {
    const other = forms(b);
    for (const form of forms(a)) if (other.has(form)) return true;
    return false;
  };

  const ending = (/** @type {string} */ typed, /** @type {string} */ word) =>
    word.length > 3 &&
    [word, word.replace(/e$/, "")].some((base) => {
      if (!typed.startsWith(base) || typed === base) return false;
      let rest = typed.slice(base.length);
      if (rest[0] === base.at(-1) && !/[aeiou]/.test(rest[0])) rest = rest.slice(1);
      return "ation".startsWith(rest) || "ing".startsWith(rest);
    });

  const read = /** @type {Map<string, { words: string[], tight: boolean[] }>} */ (new Map());
  const split = (/** @type {string} */ text) => {
    let page = read.get(text);
    if (page) return page;
    const parts = fold(text).split(/([^\p{L}\p{N}]+)/u);
    page = { words: [], tight: [] };
    for (let at = 0; at < parts.length; at += 2) {
      if (!parts[at]) continue;
      page.words.push(parts[at]);
      page.tight.push(/^[-_./]+$/.test(parts[at + 1] || ""));
    }
    read.set(text, page);
    return page;
  };

  const startsAt = (
    /** @type {{ words: string[], tight: boolean[] }} */ page,
    /** @type {number} */ at,
    /** @type {string} */ typed,
    /** @type {boolean} */ last,
    /** @type {boolean} */ whole
  ) => {
    const first = page.words[at];
    if (whole) {
      let run = "";
      for (let next = at; next < page.words.length && next < at + 4; next++) {
        run += page.words[next];
        if (run === typed || singulars(run).some((one) => singulars(typed).includes(one))) return true;
      }
      return false;
    }
    if (typed.length === 1 && !last) return first === typed;
    if (first.startsWith(typed) || alike(typed, first) || (last && singulars(first).some((one) => ending(typed, one))))
      return true;
    let joined = first;
    for (let next = at + 1; next < page.words.length && next < at + 4; next++) {
      const tight = page.tight[next - 1];
      if (!tight && (first.length < 3 || small.has(first))) return false;
      const over = typed.length - joined.length;
      joined += page.words[next];
      if (joined.startsWith(typed) && over >= (tight || last ? 1 : 2)) return true;
      if (alike(typed, joined)) return true;
      if (!typed.startsWith(joined)) return false;
    }
    return false;
  };

  const matches = (/** @type {string} */ text, /** @type {string} */ term, whole = false) => {
    const all = fold(term)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
    const asked = all.filter((word, at) => !filler.has(word) || (at === all.length - 1 && !/^tools?$/.test(word)));
    const typed = asked.length ? asked : all;
    if (!typed.length) return fold(text).includes(fold(term).trim());
    const page = split(text);
    const from = (/** @type {number} */ index) => {
      if (index === typed.length) return true;
      let chunk = "";
      for (let end = index; end < typed.length && end < index + 4; end++) {
        chunk += typed[end];
        const last = end === typed.length - 1;
        if (page.words.some((_, at) => startsAt(page, at, chunk, last, whole)) && from(end + 1)) return true;
      }
      return false;
    };
    return from(0);
  };
  const pick = (
    /** @type {{ name: string, text: string, group?: string }[]} */ entries,
    /** @type {string} */ term
  ) => {
    const strong = entries.map((entry) => matches(entry.name, term));
    const named = strong.includes(true);
    const hits = entries.map((entry, at) => strong[at] || matches(entry.text, term, named));
    if (hits.includes(true)) return hits;
    return entries.map((entry) => matches(`${entry.text} , ${entry.group || ""}`, term));
  };
  return Object.assign(matches, { pick });
}
