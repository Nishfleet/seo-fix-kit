(() => {
  const ADDRESS_ERRORS = new Set(["INVALID", "PRIVATE_ADDRESS", "DOMAIN_NOT_FOUND"]);

  const folded = (text) =>
    text
      .toLowerCase()
      .replace(/[‘’‚‛ʼ′]/g, "'")
      .replace(/[“”„‟″«»‹›]/g, '"');

  const unwrapped = (text) => {
    let term = text;
    for (let last; last !== term; ) {
      last = term;
      term = term.replace(/^(?:\(([\s\S]*)\)|\[([\s\S]*)\]|["'`]([\s\S]*)["'`])$/, "$1$2$3").trim();
    }
    return term;
  };

  const searchTries = (text) => {
    let tidy = text;
    let last;
    do {
      last = tidy;
      tidy = unwrapped(tidy)
        .split(/\s+/)
        .map((word) => word.replace(/[.?!,;:…]+$/, "") || word)
        .join(" ");
    } while (tidy !== last);
    const bare = tidy
      .split(" ")
      .map((word) => word.replace(/^<\/?|\/?>$/g, "") || word)
      .join(" ");
    return [tidy, unwrapped(text), bare];
  };

  function finder() {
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
    const synonyms = (
      Object.entries({
        404: ["not found"],
        charged: ["payment"],
        claudebot: ["ai crawler"],
        colleague: ["teammate"],
        cost: ["price", "pricing"],
        coworker: ["teammate"],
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
      "alerts team": ["alerts"],
      "notifications team": ["notifications"],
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
    const odd = ({
      indices: "index",
      analyses: "analysis",
      criteria: "criterion",
      statuses: "status",
      aliases: "alias",
      menus: "menu",
      skus: "sku"
    });
    const fold = (value) =>
      value
        .toLowerCase()
        .replace(/['‘’‚‛ʼ′]/g, "")
        .replace(/colour/g, "color")
        .replace(/(optim|local|canonical|personal|organ|custom|priorit|summar|categor)is/g, "$1iz");

    const readSingulars = (word) => {
      if (/\d(?:xx)?s$/.test(word)) return [word, word.slice(0, -1)];
      const end = /[a-z]*$/.exec(word)?.[0] || "";
      let ones = ([]);
      if (Object.hasOwn(odd, end)) ones = [odd[end]];
      else if (/^(?:news|https|analytics|this|its|was|has|does|yes|axis|cms|sms|aws|dns|ios)$|sis$/.test(end)) ones = [];
      else if (end.length > 4 && end.endsWith("ies")) ones = [`${end.slice(0, -3)}y`, end.slice(0, -1)];
      else if (end.length > 4 && /(?:ss|x|z|ch|sh)es$/.test(end)) ones = [end.slice(0, -2), end.slice(0, -1)];
      else if (end.length > 2 && /[^su]s$/.test(end)) ones = [end.slice(0, -1)];
      return [word, ...ones.map((one) => word.slice(0, word.length - end.length) + one)];
    };

    const plain = (new Map());
    const singulars = (word) => {
      let ones = plain.get(word);
      if (!ones) plain.set(word, (ones = readSingulars(word)));
      return ones;
    };

    const known = (new Map());
    const forms = (word) => {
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
    const alike = (a, b) => {
      const other = forms(b);
      for (const form of forms(a)) if (other.has(form)) return true;
      return false;
    };

    const ending = (typed, word) =>
      word.length > 3 &&
      [word, word.replace(/e$/, "")].some((base) => {
        if (!typed.startsWith(base) || typed === base) return false;
        let rest = typed.slice(base.length);
        if (rest[0] === base.at(-1) && !/[aeiou]/.test(rest[0])) rest = rest.slice(1);
        return "ation".startsWith(rest) || "ing".startsWith(rest);
      });

    const read = (new Map());
    const split = (text) => {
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
      page,
      at,
      typed,
      last,
      whole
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

    const wordsOf = (term) =>
      fold(term)
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
    const meaningful = (term) => {
      const all = wordsOf(term);
      const asked = all.filter(
        (word, at) => !asking.has(word) && (!filler.has(word) || (at === all.length - 1 && !/^tools?$/.test(word)))
      );
      return asked.length ? asked : all;
    };

    const holds = (text, typed, whole) => {
      const page = split(text);
      const from = (index) => {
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

    const swapped = (new Map());
    const readings = (typed) => {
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

    const level = (text, typed, whole) => {
      if (holds(text, typed, whole)) return 2;
      return readings(typed).some((reading, at) => at > 0 && holds(text, reading, true)) ? 1 : 0;
    };

    const matches = (text, term, whole = false, literal = false) => {
      const typed = meaningful(term);
      if (!typed.length) return fold(text).includes(fold(term).trim());
      return literal ? holds(text, typed, whole) : level(text, typed, whole) > 0;
    };

    const making = /^(?:creat(?:e|ing)|mak(?:e|ing)|generat(?:e|ing)|build(?:ing)?)$/;

    const lacking = (entries, typed) => {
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

    const subject = (words) =>
      words
        .map((word) => singulars(word).at(-1))
        .filter((word) => !/^(?:check|issue|error|problem)$/.test(word || ""))
        .join(" ");

    const ranked = (
      entries,
      term
    ) => {
      const raw = wordsOf(term);
      const typed = meaningful(term);
      if (!typed.length) return entries.map((entry) => (fold(entry.text).includes(fold(term).trim()) ? 1 : 0));
      const scored = (words) => {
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

  const pick = (entries, term) => {
    const scores = ranked(entries, term);
    const topic = subject(meaningful(term));
    if (!topic) return scores;
    const about = new Map();
    const covers = (topics) => {
      if (!about.has(topics))
        about.set(
          topics,
          topics.split(",").some((one) => subject(meaningful(one)) === topic)
        );
      return about.get(topics);
    };
    return scores.map((score, at) => {
      const { topics } = entries[at];
      return topics && covers(topics) ? Math.max(score, 20) : score;
    });
  };

    const near = (a, b) => {
      if (Math.abs(a.length - b.length) > 1) return false;
      let start = 0;
      while (start < a.length && a[start] === b[start]) start++;
      let end = 0;
      while (end < a.length - start && end < b.length - start && a.at(-1 - end) === b.at(-1 - end)) end++;
      const left = Math.max(a.length, b.length) - start - end;
      if (left <= 1) return true;
      return left === 2 && a.length === b.length && a[start] === b[start + 1] && a[start + 1] === b[start];
    };

    const closest = (entries, term, most = 6) => {
      const asked = meaningful(term).filter(
        (word) => word.length > 1 && word !== "not" && !small.has(word) && !generic.has(word)
      );
      const found = entries.map((entry, at) => {
        const title = entry.title ?? entry.name;
        let words = 0;
        let score = 0;
        let named = false;
        for (const word of asked) {
          const short = word.length < 3;
          let worth = 0;
          if (level(title, [word], short)) worth = 6;
          else if (level(entry.name, [word], short)) worth = 4;
          else if (word.length > 3 && split(entry.name).words.some((other) => near(word, other))) worth = 3;
          else if (holds(entry.text, [word], true)) worth = 1;
          if (!worth) continue;
          words += 1;
          score += worth;
          named ||= worth > 1;
        }
        return { at, words, score, named };
      });
      const hits = found.filter((one) => one.words);
      const named = hits.filter((one) => one.named);
      const pool = named.length ? named : hits;
      const top = Math.max(0, ...pool.map((one) => one.words));
      return pool
        .filter((one) => one.words === top)
        .sort((a, b) => b.score - a.score || a.at - b.at)
        .slice(0, most)
        .map((one) => one.at);
    };
    const core = (term) => meaningful(term).filter((word) => !generic.has(word));
    return Object.assign(matches, { pick, closest, core, words: meaningful });
  }

  const matches = finder();

  const make = (tag, props = {}, text = "") => {
    const el = Object.assign(document.createElement(tag), props);
    if (text) el.textContent = text;
    return el;
  };

  const spaced = (root, skip) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const apart = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode())
      if (!skip?.contains(node)) apart.push(node.data);
    return apart.join(" ");
  };

  const listFilter = () => {
    const box = document.querySelector("main .list-filter");
    if (!box) return;
    const input = box.querySelector("input");
    const empty = box.querySelector(".list-filter-empty");
    const live = box.querySelector("[role='status']");
    const items = [...document.querySelectorAll("main [data-filter-item]")];
    const chips = document.querySelector("main .group-chips");
    const sections = [...document.querySelectorAll("main .growth-section[data-filter-group]")];
    const groups = [...document.querySelectorAll("main [data-filter-group]")];
    const bands = [...input.closest("main").querySelectorAll(":scope > .band")].filter((band) =>
      band.querySelector(":scope > [data-filter-group]")
    );
    const marks = new Map(
      [...items, ...groups, ...bands].map((node) => {
        const mark = document.createTextNode("");
        node.before(mark);
        return [node, mark];
      })
    );
    const arrange = (nodes, rank) => {
      const lists = new Map();
      for (const node of nodes) {
        const parent = marks.get(node).parentNode;
        if (!lists.has(parent)) lists.set(parent, []);
        lists.get(parent).push(node);
      }
      for (const own of lists.values()) {
        if (own[0].closest(".side-api")) continue;
        const ranked = [...own].sort((a, b) => rank(b) - rank(a));
        const seen = ranked.filter((node) => !node.hidden);
        if (seen.every((node, at) => !at || seen[at - 1].compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING))
          continue;
        ranked.forEach((node, at) => {
          const mark = marks.get(own[at]);
          if (mark.nextSibling !== node) mark.after(node);
        });
      }
    };
    const lead = empty.querySelector("strong");
    const hint = empty.querySelector("[data-filter-hint]");
    const label = (near) => {
      const title = near ? "Closest matches." : "Nothing matches.";
      const advice = near ? "None has every word. Try another word" : "Try another word";
      if (lead.textContent !== title) lead.textContent = title;
      if (hint.textContent !== advice) hint.textContent = advice;
    };
    let near = false;
    box.classList.add("is-wired");
    chips?.classList.add("is-wired");
    const liveText = document.createTextNode(live.textContent);
    live.replaceChildren(liveText);
    const say = (text) => {
      liveText.nodeValue = text;
    };
    const main = input.closest("main");
    const inHero = Boolean(box.closest(".hero, .enter"));
    const showResults = (shown) => {
      const first = shown
        ? [...main.querySelectorAll("[data-filter-item]:not([hidden])")].find((item) => item.getClientRects().length)
        : empty;
      const height = window.visualViewport?.height || window.innerHeight;
      if (!first || first.getBoundingClientRect().bottom <= height) return;
      const head = document.querySelector(".site-header")?.getBoundingClientRect().bottom || 0;
      const by = input.getBoundingClientRect().top - head - 12;
      if (by > 0) window.scrollBy({ top: by, behavior: "instant" });
    };
    const pick = (id) => {
      for (const section of sections) section.classList.toggle("is-off", Boolean(id) && section.id !== id);
      for (const chip of chips?.children || []) chip.setAttribute("aria-pressed", String(chip.dataset.target === id));
    };
    const keepGroup = (id) => history.replaceState({ ...history.state, group: id }, "");
    const filter = (typing) => {
      if (chips) pick("");
      if (chips && typing) keepGroup("");
      const entries = items.map((item) => {
        const heading = item.closest("details[data-filter-group]")?.querySelector("summary h2");
        const tag = item.querySelector(".check-sev, a > em");
        const words = item.dataset.filterItem;
        const name = item.querySelector("strong") || item.querySelector("a") || item.lastElementChild;
        const title = spaced(name, name.querySelector(":scope > span"));
        return {
          title,
          name: folded(`${spaced(name)} , ${words}`),
          text: folded(`${spaced(item, tag)} , ${words}`),
          group: folded(`${tag?.textContent || ""} ${heading?.textContent || ""}`),
          topics: folded(item.closest("[data-filter-topics]")?.dataset.filterTopics || "")
        };
      });
      const tries = searchTries(folded(input.value.trim()));
      const query = tries.find((term) => matches.pick(entries, term).some(Boolean)) ?? tries[0];
      const hits = query ? matches.pick(entries, query) : [];
      const ranked = query && !hits.some(Boolean) ? matches.closest(entries, query) : [];
      ranked.forEach((at, place) => (hits[at] = ranked.length - place));
      near = ranked.length > 0;
      let shown = 0;
      for (const [at, item] of items.entries()) {
        const hit = !query || Boolean(hits[at]);
        item.hidden = !hit;
        if (hit) shown += 1;
      }
      for (const group of groups) {
        const matches = [...group.querySelectorAll("[data-filter-item]")].filter((item) => !item.hidden).length;
        group.hidden = !matches;
        const count = group.querySelector(".side-count")?.firstChild;
        if (count && count.nodeValue !== String(matches)) count.nodeValue = String(matches);
        const tally = group.querySelector(".group-count");
        if (tally) tally.textContent = query ? `${matches} of ${tally.dataset.total}` : `${tally.dataset.total} checks`;
        if (group.tagName !== "DETAILS") continue;
        if (query && !("filterOpen" in group.dataset)) group.dataset.filterOpen = String(group.open);
        if (query) group.open = true;
        else if ("filterOpen" in group.dataset) {
          group.open = group.dataset.filterOpen === "true";
          delete group.dataset.filterOpen;
        }
      }
      for (const band of bands)
        band.hidden = [...band.querySelectorAll(":scope > [data-filter-group]")].every((group) => group.hidden);
      const score = new Map(items.map((item, at) => [item, hits[at] || 0]));
      const best = (node) =>
        Math.max(0, ...[...node.querySelectorAll("[data-filter-item]")].map((item) => score.get(item)));
      arrange(items, (item) => score.get(item));
      arrange(groups, best);
      arrange(bands, best);
      empty.hidden = shown > 0 && !near;
      label(near);
      if (chips) chips.hidden = !shown;
      const counted = `${shown} ${near ? "closest " : ""}${shown === 1 ? "match" : "matches"}`;
      say(!query ? "" : shown ? counted : "Nothing matches");
      if (!inHero) return;
      main.classList.toggle("is-filtering", Boolean(query));
      live.classList.toggle("sr-only", !query || !shown);
      if (query && typing) showResults(shown);
    };
    input.addEventListener("input", () => filter(true));
    const showGroup = (chip) => {
      pick(chip.dataset.target);
      main.classList.add("is-filtering");
      if (!chip.dataset.target) return;
      const shown = items.filter((item) => !item.hidden && !item.closest(".is-off")).length;
      empty.hidden = shown > 0 && !near;
      say(`${chip.textContent}: ${shown} ${shown === 1 ? "integration" : "integrations"}`);
    };
    const reveal = (chip) => {
      const box = chip.getBoundingClientRect();
      const frame = chips.getBoundingClientRect();
      if (box.left < frame.left || box.right > frame.right)
        chips.scrollLeft += box.left - frame.left - (frame.width - box.width) / 2;
    };
    const restore = () => {
      const chosen = [...(chips?.children || [])].find((chip) => chip.dataset.target === history.state?.group);
      if (input.value) filter(false);
      if (chosen?.dataset.target) {
        showGroup(chosen);
        reveal(chosen);
      }
    };
    window.addEventListener("pageshow", restore);
    restore();
    empty.querySelector("[data-filter-clear]")?.addEventListener("click", () => {
      input.value = "";
      input.dispatchEvent(new Event("input"));
      input.focus();
    });
    chips?.addEventListener("click", (event) => {
      const chip = event.target.closest("button");
      if (!chip) return;
      keepGroup(chip.dataset.target);
      showGroup(chip);
      showResults(true);
    });
  };

  const planPicker = () => {
    const picker = document.querySelector("main .compare-picker");
    const table = document.querySelector("main table.compare");
    if (!picker || !table) return;
    picker.addEventListener("click", (event) => {
      const button = event.target.closest("button");
      if (!button) return;
      const index = [...picker.children].indexOf(button);
      for (const row of table.rows) {
        if (row.cells.length === 1) continue;
        [...row.cells].forEach((cell, at) => cell.classList.toggle("compare-off", at > 0 && at !== index + 1));
      }
      [...picker.children].forEach((item, at) => item.setAttribute("aria-pressed", String(at === index)));
    });
    picker.classList.add("is-wired");
  };

  const linkOnly = (para) => {
    if (para.tagName !== "P" || para.className || !para.querySelector("a")) return false;
    const rest = [...para.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join("")
      .replace(/[·,.|]|\b(or|and|see|vs)\b|\s/gi, "");
    return !rest && [...para.children].every((child) => child.tagName === "A");
  };

  const linkRows = () => {
    const sections = document.querySelectorAll("main > section:not(.hero):not(.site-cta), main > .band:not(.site-cta)");
    for (const section of sections) {
      const body = [...section.children].filter((child) => child.tagName !== "H2");
      if (!body.length || section.querySelector(".next-links") || !body.every(linkOnly)) continue;
      const row = make("ul", { className: "next-links" });
      for (const link of body.flatMap((para) => [...para.querySelectorAll("a")])) {
        const label = link.textContent.trim();
        link.textContent = label.charAt(0).toUpperCase() + label.slice(1);
        if (!label.endsWith("→")) link.append(make("span", { className: "next-arrow", ariaHidden: "true" }, "→"));
        const item = make("li");
        item.append(link);
        row.append(item);
      }
      body[0].replaceWith(row);
      body.slice(1).forEach((para) => para.remove());
    }
  };

  const askForAddress = (form, input, note) => {
    const clear = () => {
      note.hidden = true;
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-describedby");
    };
    const show = (message) => {
      note.textContent = message;
      note.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-describedby", note.id);
    };
    form.noValidate = true;
    form.addEventListener(
      "submit",
      (event) => {
        const value = input.value.trim();
        const problem = value ? window.sfkAddressError?.(value) : "Enter the address of a public page, like example.com/about.";
        if (!problem) return clear();
        event.preventDefault();
        event.stopImmediatePropagation();
        show(problem);
        input.focus();
      },
      true
    );
    input.addEventListener("input", clear);
    return show;
  };

  const roundThree = () => {
    const endForm = document.querySelector("main .nl-end-check");
    if (endForm) askForAddress(endForm, endForm.querySelector("input"), document.getElementById("end-check-error"));
    const checkForm = document.querySelector("main #check-form");
    const input = checkForm?.querySelector("input");
    const note = document.getElementById("url-field-error");
    if (checkForm && input && note) {
      const show = askForAddress(checkForm, input, note);
      const result = document.querySelector("main .result");
      const moveError = () => {
        const error = result.querySelector(".error-box");
        if (
          !error ||
          !result.classList.contains("show") ||
          !error.textContent.trim() ||
          error.querySelector(".error-retry") ||
          !ADDRESS_ERRORS.has(error.dataset.code)
        )
          return;
        const part = (name) => error.querySelector(name)?.textContent.trim() || "";
        show([part(".error-message"), part(".error-next")].filter(Boolean).join(" ") || error.textContent.trim());
        result.classList.remove("show");
        error.removeAttribute("role");
        error.textContent = "";
        const land = () => {
          const box = checkForm.getBoundingClientRect();
          const above = input.getBoundingClientRect().top < 72;
          const button = checkForm.querySelector("button");
          const end = Math.max(note.getBoundingClientRect().bottom, button.getBoundingClientRect().bottom);
          if (!above && end <= window.innerHeight) return;
          const by = above ? box.top - 96 : Math.min(end + 16 - window.innerHeight, box.top - 96);
          window.scrollBy({ top: by, behavior: "instant" });
        };
        const keep = () => {
          const at = document.activeElement;
          if (!at || at === document.body || at === error) input.focus({ preventScroll: true });
          land();
        };
        input.focus({ preventScroll: true });
        land();
        requestAnimationFrame(keep);
        setTimeout(keep, 350);
        if (document.readyState !== "complete") addEventListener("load", keep, { once: true });
      };
      if (result) {
        moveError();
        new MutationObserver(moveError).observe(result, { attributes: true, childList: true, subtree: true });
      }
    }
    for (const button of document.querySelectorAll("main .prompt-list .prompt-copy")) {
      const label = button.getAttribute("aria-label");
      copyButton(() => label.replace(/^Copy: /, ""), label, button);
    }
  };

  const roundFour = () => {
    for (const more of document.querySelectorAll("main .roadmap-column .roadmap-more")) {
      const items = [...more.closest(".roadmap-column").querySelectorAll(".roadmap-item")];
      const first = items.find((item) => item.hasAttribute("data-fold"));
      more.addEventListener("click", () => {
        for (const item of items) item.removeAttribute("data-fold");
        more.remove();
        first?.querySelector("a")?.focus();
      });
    }
    for (const para of document.querySelectorAll("main p")) {
      if (para.querySelectorAll("a").length >= 3 && (para.textContent.match(/ · /g) || []).length >= 2) para.classList.add("dot-links");
    }
    for (const heading of document.querySelectorAll("main :is(h1, h2, h3)")) {
      const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (node.data.includes("SEO Fix Kit")) node.data = node.data.replace(/SEO Fix Kit/g, "SEO\u00a0Fix\u00a0Kit");
    }
  };

  const roundFive = () => {
    const main = document.querySelector("main");
    if (!main) return;
    const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) =>
        node.parentElement.closest("code, pre, kbd, samp, script, style, textarea, input, [translate='no']")
          ? NodeFilter.FILTER_REJECT
          : NodeFilter.FILTER_ACCEPT
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.nodeValue.includes("'")) node.nodeValue = node.nodeValue.replace(/(\w)'(\w)/g, "$1\u2019$2").replace(/(\s|^)'(\w)/g, "$1\u2018$2").replace(/(\w[.,!?]?)'(\s|$|[.,;:!?)])/g, "$1\u2019$2");
    }
  };

  async function copyAndAnnounce(text, fallback) {
    const { document, navigator } = globalThis;
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      copied = Boolean(fallback?.(text));
    }
    let live = document.getElementById("copy-status");
    if (!live) {
      live = document.createElement("p");
      live.id = "copy-status";
      live.className = "sr-only";
      live.setAttribute("role", "status");
      document.body.append(live);
    }
    live.textContent = "";
    setTimeout(() => (live.textContent = copied ? "Copied" : "Couldn't copy. Select the text and copy it instead."), 50);
    return copied;
  }

  const copyButton = (getText, label, button = make("button", { type: "button", className: "code-copy" }, "Copy")) => {
    button.setAttribute("aria-label", label);
    button.addEventListener("click", async () => {
      const done = await copyAndAnnounce(getText());
      button.textContent = done ? "Copied" : "Couldn't copy";
      clearTimeout(Number(button.dataset.timer));
      button.dataset.timer = String(setTimeout(() => (button.textContent = "Copy"), done ? 1600 : 3000));
    });
    return button;
  };

  const roundSix = () => {
    for (const pre of document.querySelectorAll("main :is(pre:is(.help-code, .api-code), .install-steps pre)")) {
      const served = pre.parentElement.classList.contains("code-wrap") && pre.nextElementSibling?.matches(".code-copy");
      if (served) copyButton(() => pre.textContent, pre.nextElementSibling.getAttribute("aria-label"), pre.nextElementSibling);
      if (pre.parentElement.classList.contains("code-wrap")) continue;
      const wrap = make("div", { className: "code-wrap" });
      pre.before(wrap);
      wrap.append(pre, copyButton(() => pre.textContent, `Copy ${pre.getAttribute("aria-label") || "code"}`));
    }
    for (const para of document.querySelectorAll("main p.dot-links")) {
      const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (node.parentElement === para && / · /.test(node.data)) node.data = node.data.replace(/ · /g, "\u00a0· ");
    }
  };

  const endpointMenu = () => {
    const menu = document.querySelector("main .side-api .api-jump");
    menu?.addEventListener("toggle", () => {
      if (!menu.open) return;
      menu.closest(".side-api").scrollIntoView();
      const current = menu.querySelector(".api-groups a[aria-current]");
      const group = current?.closest("details");
      if (!group || !menu.querySelector(":scope > summary").getClientRects().length) return;
      group.open = true;
      let box = current.parentElement;
      while (box !== menu && (box.scrollHeight <= box.clientHeight || getComputedStyle(box).overflowY === "visible"))
        box = box.parentElement;
      box.scrollTop += current.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 2;
    });
    const list = menu?.querySelector(".api-groups");
    list?.addEventListener("click", ({ target }) => {
      const group = target.closest("summary")?.parentElement;
      if (!group?.matches("details[data-filter-group]") || menu.querySelector(":scope > summary").getClientRects().length)
        return;
      requestAnimationFrame(() => {
        if (!group.open) return;
        const frame = list.getBoundingClientRect();
        const box = group.getBoundingClientRect();
        const over = Math.min(box.bottom - Math.min(frame.bottom, innerHeight), box.top - frame.top);
        if (over > 0) list.scrollTop += over;
      });
    });
  };

  const currentSection = () => {
    const marks = [...document.querySelectorAll('main .legal-toc a[href^="#"]')]
      .map((link) => [link, document.getElementById(link.getAttribute("href").slice(1))])
      .filter(([, heading]) => heading);
    if (!marks.length) return;
    let queued = false;
    const mark = () => {
      queued = false;
      const end = scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      const line = end ? innerHeight : (document.querySelector(".site-header")?.getBoundingClientRect().bottom || 0) + 48;
      const current = marks.findLast(([, heading]) => heading.getBoundingClientRect().top <= line)?.[0];
      for (const [link] of marks) {
        if (link === current) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      }
    };
    const queue = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(mark);
    };
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    mark();
  };

  const run = () => {
    if (document.documentElement.dataset.look !== "new") return;
    planPicker();
    listFilter();
    linkRows();
    roundThree();
    roundFour();
    roundFive();
    roundSix();
    endpointMenu();
    currentSection();
  };

  const markOnScreen = () => {
    for (const node of document.querySelectorAll("main.hero-light > :is(section, .band, .grid, .panel)")) {
      if (node.getBoundingClientRect().top < innerHeight) node.setAttribute("data-seen", "");
    }
  };

  const start = () => {
    try {
      run();
    } finally {
      markOnScreen();
      document.documentElement.classList.add("nl-ready");
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
