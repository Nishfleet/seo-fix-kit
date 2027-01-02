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
    const small = new Set("a an and are as at be by can for from in is it its no not of on or so the to use we with you".split(" "));
    const filler = new Set("a an and can do for free get how i me my of the to tool tools".split(" "));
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

    const singulars = (word) => {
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
      if (whole) {
        let run = "";
        for (let next = at; next < page.words.length && next < at + 4; next++) {
          run += page.words[next];
          if (run === typed || singulars(run).some((one) => singulars(typed).includes(one))) return true;
        }
        return false;
      }
      if (typed.length === 1 && !last) return first === typed;
      if (first.startsWith(typed) || alike(typed, first) || (last && singulars(first).some((one) => ending(typed, one)))) return true;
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

    const matches = (text, term, whole) => {
      const all = fold(term)
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
      const asked = all.filter((word, at) => !filler.has(word) || (at === all.length - 1 && !/^tools?$/.test(word)));
      const typed = asked.length ? asked : all;
      if (!typed.length) return fold(text).includes(fold(term).trim());
      const page = split(text);
      const from = (index) => {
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
      const pick = (entries, term) => {
      const strong = entries.map((entry) => matches(entry.name, term));
      const named = strong.includes(true);
      const hits = entries.map((entry, at) => strong[at] || matches(entry.text, term, named));
      if (hits.includes(true)) return hits;
      return entries.map((entry) => matches(`${entry.text} , ${entry.group || ""}`, term));
    };
    return Object.assign(matches, { pick });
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
      const first = shown ? items.find((item) => !item.hidden && item.getClientRects().length) : empty;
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
    input.addEventListener("input", () => {
      if (chips) pick("");
      const entries = items.map((item) => {
        const heading = item.closest("details[data-filter-group]")?.querySelector("summary h2");
        const tag = item.querySelector(".check-sev");
        const words = item.dataset.filterItem;
        const name = item.querySelector("strong") || item.querySelector("a") || item.lastElementChild;
        return {
          name: folded(`${spaced(name)} , ${words}`),
          text: folded(`${spaced(item, tag)} , ${words}`),
          group: folded(`${tag?.textContent || ""} ${heading?.textContent || ""}`)
        };
      });
      const tries = searchTries(folded(input.value.trim()));
      const query = tries.find((term) => matches.pick(entries, term).includes(true)) ?? tries[0];
      const hits = query ? matches.pick(entries, query) : [];
      let shown = 0;
      for (const [at, item] of items.entries()) {
        const hit = !query || hits[at];
        item.hidden = !hit;
        if (hit) shown += 1;
      }
      for (const group of document.querySelectorAll("main [data-filter-group]")) {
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
      for (const area of main.querySelectorAll(":scope > .band")) {
        const groups = area.querySelectorAll(":scope > [data-filter-group]");
        if (groups.length) area.hidden = [...groups].every((group) => group.hidden);
      }
      empty.hidden = shown > 0;
      if (chips) chips.hidden = !shown;
      say(!query ? "" : shown ? `${shown} ${shown === 1 ? "match" : "matches"}` : "Nothing matches");
      if (!inHero) return;
      main.classList.toggle("is-filtering", Boolean(query));
      live.classList.toggle("sr-only", !query || !shown);
      if (query) showResults(shown);
    });
    empty.querySelector("[data-filter-clear]")?.addEventListener("click", () => {
      input.value = "";
      input.dispatchEvent(new Event("input"));
      input.focus();
    });
    chips?.addEventListener("click", (event) => {
      const chip = event.target.closest("button");
      if (!chip) return;
      pick(chip.dataset.target);
      if (!chip.dataset.target) return;
      const shown = items.filter((item) => !item.hidden && !item.closest(".is-off")).length;
      empty.hidden = shown > 0;
      say(`${chip.textContent}: ${shown} ${shown === 1 ? "integration" : "integrations"}`);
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
      const text = button.getAttribute("aria-label").replace(/^Copy: /, "");
      button.addEventListener("click", async () => {
        await navigator.clipboard?.writeText(text).catch(() => {});
        button.textContent = "Copied";
        setTimeout(() => (button.textContent = "Copy"), 1600);
      });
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

  const copyButton = (getText, label, button = make("button", { type: "button", className: "code-copy" }, "Copy")) => {
    button.setAttribute("aria-label", label);
    button.addEventListener("click", async () => {
      let done = true;
      try {
        await navigator.clipboard.writeText(getText());
      } catch {
        done = false;
      }
      let live = document.getElementById("copy-status");
      if (!live) {
        live = make("p", { id: "copy-status", className: "sr-only", role: "status" });
        document.body.append(live);
      }
      live.textContent = "";
      setTimeout(() => (live.textContent = done ? "Copied" : "Couldn’t copy. Select the text and copy it instead."), 50);
      button.textContent = done ? "Copied" : "Couldn’t copy";
      setTimeout(() => (button.textContent = "Copy"), done ? 1600 : 3000);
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
    menu?.addEventListener("toggle", () => menu.open && menu.closest(".side-api").scrollIntoView());
    const nav = menu?.closest(".side-api");
    nav?.addEventListener("click", ({ target }) => {
      const group = target.closest("summary")?.parentElement;
      if (!group?.matches("details[data-filter-group]") || menu.querySelector(":scope > summary").getClientRects().length)
        return;
      requestAnimationFrame(() => {
        if (!group.open) return;
        const over = group.getBoundingClientRect().bottom - nav.getBoundingClientRect().bottom;
        if (over > 0) nav.scrollTop += over;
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
