/** @returns the matcher every public find box uses. Each typed word must start a word in the text, in any order,
 * allowing for plurals, -ing and -ation endings, words written joined, hyphened or apart, and the synonyms listed here;
 * question and filler words are left out, `whole` allows only whole words and plurals, and metric acronyms are always
 * whole. `pick` scores each entry of a list, 0 for one to hide: the shown title counts first, then a keyword that is the whole query, then its other keywords, then
 * the rest of the entry (whole words only while a name matches), and its group's words only when nothing else matches.
 * When nothing matches at all, generic words such as "fix" or "checker" are dropped and the list is searched again.
 * `closest` names the entries nearest a query that shows nothing. Self-contained, so a page can inline it as source
 * text.
 */
export function finder() {
  const small = new Set(
    "a an and are as at be by can for from in is it its no not of on or so the to use we with you".split(" ")
  );
  const filler = new Set("a an and for free get i me my of the to tool tools".split(" "));
  const asking = new Set(
    (
      "actually also although am any anyway are arent be because been being but by can cannot cant could did didnt " +
      "do does doesnt dont even ever had happen happens has hasnt have hows how if im is isnt it its ive " +
      "just may might must or our please really shall should so some still than that their them then there " +
      "theres these they this those though unless very was wasnt we were what whats when where whether " +
      "which while who why will wont would you your"
    ).split(" ")
  );
  const generic = new Set(
    (
      "all app at here nothing check checker connect fix free from generator good in long many mean meaning much need on online page set setup " +
      "show showing simulator site test tester tool tools up use using validator want website with work working wrong"
    ).split(" ")
  );
  const acronyms = new Set(["cls", "inp", "lcp"]);
  const synonyms = /** @type {[string, string[]][]} */ (
    Object.entries({
      404: ["not found"],
      charged: ["payment"],
      claudebot: ["ai crawler"],
      cost: ["price", "pricing"],
      create: ["start", "add", "build"],
      credits: ["usage", "allowance"],
      delete: ["remove"],
      download: ["export"],
      excel: ["spreadsheet", "xlsx", "sheets"],
      export: ["download", "csv"],
      findings: ["issues"],
      generate: ["generator"],
      gptbot: ["ai crawler"],
      hacked: ["injected"],
      "log in": ["signin"],
      login: ["signin"],
      "log into": ["signin"],
      "message team": ["alerts"],
      "tell team": ["alerts"],
      "alert team": ["alerts"],
      make: ["create", "generator"],
      malware: ["injected", "hacked"],
      "notify team": ["alerts"],
      new: ["start", "create", "add"],
      perplexitybot: ["ai crawler"],
      photos: ["images"],
      pictures: ["images"],
      price: ["pricing", "cost"],
      problems: ["issues"],
      quota: ["usage", "allowance"],
      receive: ["arrive"],
      receiving: ["arrive"],
      remove: ["delete"],
      run: ["start"],
      simulator: ["preview"],
      spreadsheet: ["excel", "sheets"],
      trigger: ["start", "run"],
      woocommerce: ["wordpress"]
    })
  );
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

  const readSingulars = (/** @type {string} */ word) => {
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

  const plain = /** @type {Map<string, string[]>} */ (new Map());
  const singulars = (/** @type {string} */ word) => {
    let ones = plain.get(word);
    if (!ones) plain.set(word, (ones = readSingulars(word)));
    return ones;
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
    if (whole || acronyms.has(typed)) {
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

  const wordsOf = (/** @type {string} */ term) =>
    fold(term)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  const meaningful = (/** @type {string} */ term) => {
    const all = wordsOf(term);
    const asked = all.filter(
      (word, at) => !asking.has(word) && (!filler.has(word) || (at === all.length - 1 && !/^tools?$/.test(word)))
    );
    return asked.length ? asked : all;
  };

  const holds = (/** @type {string} */ text, /** @type {string[]} */ typed, /** @type {boolean} */ whole) => {
    const page = split(text);
    const from = (/** @type {number} */ index) => {
      if (index === typed.length) return true;
      let chunk = "";
      for (let end = index; end < typed.length && end < index + 4; end++) {
        chunk += typed[end];
        const last = end === typed.length - 1;
        const found = page.words.some((word, at) => word[0] === chunk[0] && startsAt(page, at, chunk, last, whole));
        if (found && from(end + 1)) return true;
      }
      return false;
    };
    return from(0);
  };

  const swapped = /** @type {Map<string, string[][]>} */ (new Map());
  const readings = (/** @type {string[]} */ typed) => {
    const key = typed.join(" ");
    let all = swapped.get(key);
    if (all) return all;
    all = [typed];
    for (const [word, others] of synonyms) {
      const from = word.split(" ");
      for (const reading of [...all]) {
        const at = reading.findIndex((_, start) => from.every((part, step) => reading[start + step] === part));
        if (at < 0 || all.length > 12) continue;
        for (const other of others)
          all.push([...reading.slice(0, at), ...other.split(" "), ...reading.slice(at + from.length)]);
      }
    }
    swapped.set(key, all);
    return all;
  };

  const level = (/** @type {string} */ text, /** @type {string[]} */ typed, /** @type {boolean} */ whole) => {
    if (holds(text, typed, whole)) return 2;
    return readings(typed).some((reading, at) => at > 0 && holds(text, reading, true)) ? 1 : 0;
  };

  const matches = (/** @type {string} */ text, /** @type {string} */ term, whole = false, literal = false) => {
    const typed = meaningful(term);
    if (!typed.length) return fold(text).includes(fold(term).trim());
    return literal ? holds(text, typed, whole) : level(text, typed, whole) > 0;
  };

  const making = /^(?:creat(?:e|ing)|mak(?:e|ing)|generat(?:e|ing)|build(?:ing)?)$/;

  const lacking = (/** @type {{ title?: string, name: string }[]} */ entries, /** @type {string[]} */ typed) => {
    const none = entries.map(() => 0);
    const no = typed.indexOf("no");
    if (no < 0 || no === typed.length - 1) return none;
    const joined = `no${typed[no + 1]}`;
    if (entries.some((entry) => split(entry.name).words.includes(joined))) return none;
    const subject = typed.filter((word) => word !== "no" && !generic.has(word));
    if (!subject.length) return none;
    return entries.map((entry) => {
      const title = entry.title ?? entry.name;
      if (level(title, ["missing", ...subject], false)) return 210;
      if (/ not found$/.test(fold(title)) && level(title, subject, false)) return 210;
      if (/^no /.test(fold(title)) && level(title, subject, false)) return 200;
      return level(entry.name, ["missing", ...subject], false) ? 100 : 0;
    });
  };

  const pick = (
    /** @type {{ title?: string, name: string, text: string, group?: string }[]} */ entries,
    /** @type {string} */ term
  ) => {
    const raw = wordsOf(term);
    const typed = meaningful(term);
    if (!typed.length) return entries.map((entry) => (fold(entry.text).includes(fold(term).trim()) ? 1 : 0));
    const scored = (/** @type {string[]} */ words) => {
      const phrase = words.join(" ");
      const strong = entries.map((entry) => {
        const title = entry.title ?? entry.name;
        const keyed = entry.name.split(",").some((part) => meaningful(part).join(" ") === phrase) ? 55 : 0;
        const inTitle = level(title, words, false);
        if (!inTitle) return keyed || level(entry.name, words, false) * 15;
        const own = meaningful(title).join(" ") === phrase ? 2 : 0;
        return Math.max(keyed, 40 + inTitle * 10 + own + (holds(title, raw, false) ? 3 : 0));
      });
      const named = strong.some(Boolean);
      const scores = entries.map((entry, at) => strong[at] || (holds(entry.text, words, named) ? 5 : 0));
      if (scores.some(Boolean)) return scores;
      return entries.map((entry) => (holds(`${entry.text} , ${entry.group || ""}`, words, false) ? 1 : 0));
    };
    const scores = scored(typed);
    const thing = typed.filter((word) => !making.test(word));
    if (thing.length && thing.length < typed.length && !entries.some((entry) => holds(entry.name, typed, false)))
      for (const [at, entry] of entries.entries()) {
        const title = entry.title ?? entry.name;
        if (!level(entry.name, thing, false)) continue;
        const made = (level(title, thing, false) ? 60 : 20) + (/generator|builder/.test(fold(title)) ? 5 : 0);
        scores[at] = Math.max(scores[at], made);
      }
    for (const [at, score] of lacking(entries, typed).entries()) if (score) scores[at] += score;
    if (scores.some(Boolean)) return scores;
    const rest = typed.filter((word) => !generic.has(word));
    if (rest.length === typed.length) return scores;
    return rest.length ? scored(rest) : entries.map(() => 1);
  };

  const near = (/** @type {string} */ a, /** @type {string} */ b) => {
    if (Math.abs(a.length - b.length) > 1) return false;
    let start = 0;
    while (start < a.length && a[start] === b[start]) start++;
    let end = 0;
    while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end++;
    const left = Math.max(a.length, b.length) - start - end;
    if (left <= 1) return true;
    return left === 2 && a.length === b.length && a[start] === b[start + 1] && a[start + 1] === b[start];
  };

  const closest = (
    /** @type {{ title?: string, name: string, text: string }[]} */ entries,
    /** @type {string} */ term,
    most = 3
  ) => {
    const asked = meaningful(term).filter((word) => word.length > 2 && !generic.has(word));
    return entries
      .map((entry, at) => {
        let score = 0;
        for (const word of asked) {
          const title = entry.title ?? entry.name;
          if (level(title, [word], false)) score += 6;
          else if (level(entry.name, [word], false)) score += 4;
          else if (word.length > 3 && split(entry.name).words.some((other) => near(word, other))) score += 3;
          else if (holds(entry.text, [word], true)) score += 1;
        }
        return { at, score };
      })
      .filter((one) => one.score > 1)
      .sort((a, b) => b.score - a.score || a.at - b.at)
      .slice(0, most)
      .map((one) => one.at);
  };
  const core = (/** @type {string} */ term) => meaningful(term).filter((word) => !generic.has(word));
  return Object.assign(matches, { pick, closest, core, words: meaningful });
}
