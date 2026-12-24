(() => {
  const make = (tag, props = {}, text = "") => {
    const el = Object.assign(document.createElement(tag), props);
    if (text) el.textContent = text;
    return el;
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
    const pick = (id) => {
      for (const section of sections) section.classList.toggle("is-off", Boolean(id) && section.id !== id);
      for (const chip of chips?.children || []) chip.setAttribute("aria-pressed", String(chip.dataset.target === id));
    };
    input.addEventListener("input", () => {
      if (chips) pick("");
      const query = input.value.trim().toLowerCase();
      let shown = 0;
      for (const item of items) {
        const hit = !query || item.textContent.toLowerCase().includes(query);
        item.hidden = !hit;
        if (hit) shown += 1;
      }
      for (const group of document.querySelectorAll("main [data-filter-group]")) {
        group.hidden = ![...group.querySelectorAll("[data-filter-item]")].some((item) => !item.hidden);
        if (group.tagName !== "DETAILS") continue;
        if (query && !("filterOpen" in group.dataset)) group.dataset.filterOpen = String(group.open);
        if (query) group.open = true;
        else if ("filterOpen" in group.dataset) {
          group.open = group.dataset.filterOpen === "true";
          delete group.dataset.filterOpen;
        }
      }
      empty.hidden = shown > 0;
      live.textContent = !query ? "" : shown ? `${shown} ${shown === 1 ? "match" : "matches"}` : "Nothing matches";
    });
    chips?.addEventListener("click", (event) => {
      const chip = event.target.closest("button");
      if (!chip) return;
      pick(chip.dataset.target);
      if (!chip.dataset.target) return;
      const shown = items.filter((item) => !item.hidden && !item.closest(".is-off")).length;
      empty.hidden = shown > 0;
      live.textContent = `${chip.textContent}: ${shown} ${shown === 1 ? "integration" : "integrations"}`;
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

  const toolsCheck = () => {
    const form = document.querySelector("main form.tools-check");
    const field = form?.querySelector("input");
    const note = form?.querySelector(".field-error");
    if (!field || !note) return;
    form.addEventListener("submit", (event) => {
      if (field.value.trim()) return;
      event.preventDefault();
      note.textContent = "Enter the address of a public page, like example.com/about.";
      note.hidden = false;
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", note.id);
      field.focus();
    });
    field.addEventListener("input", () => {
      note.hidden = true;
      field.removeAttribute("aria-invalid");
      field.removeAttribute("aria-describedby");
    });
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

  const roundThree = () => {
    const checkForm = document.querySelector("main #check-form");
    const input = checkForm?.querySelector("input");
    const note = document.getElementById("url-field-error");
    if (checkForm && input && note) {
      const clear = () => {
        note.hidden = true;
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
      };
      const show = (message) => {
        note.textContent = message;
        note.hidden = false;
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", "url-field-error");
      };
      checkForm.addEventListener(
        "submit",
        (event) => {
          if (input.value.trim()) return clear();
          event.preventDefault();
          event.stopImmediatePropagation();
          show("Enter the address of a public page, like example.com/about.");
          input.focus();
        },
        true
      );
      input.addEventListener("input", clear);
      const result = document.querySelector("main .result");
      const moveError = () => {
        const error = result.querySelector(".error-box");
        if (!error || !result.classList.contains("show") || !error.textContent.trim() || error.querySelector(".error-retry")) return;
        const part = (name) => error.querySelector(name)?.textContent.trim() || "";
        show([part(".error-message"), part(".error-next")].filter(Boolean).join(" ") || error.textContent.trim());
        result.classList.remove("show");
        error.removeAttribute("role");
        error.textContent = "";
        const land = () => {
          const box = checkForm.getBoundingClientRect();
          if (box.top >= 72 && box.bottom + 80 <= window.innerHeight) return;
          const top = box.top + window.scrollY - 96;
          if (Math.abs(checkForm.getBoundingClientRect().top - 96) > 4) window.scrollTo({ top: Math.max(0, top), behavior: "instant" });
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

  const sideLayout = (aside, nodes, current) => {
    const main = document.querySelector("main");
    const layout = make("div", { className: "side-layout" });
    const body = make("div", { className: "side-body" });
    nodes[0].before(layout);
    body.append(...nodes);
    layout.append(aside, body);
    const links = [...aside.querySelectorAll("a[href^='#']")];
    if (current) current.setAttribute("aria-current", "page");
    if (!links.length) return main;
    const targets = links.map((link) => [link, document.getElementById(link.hash.slice(1))]).filter(([, target]) => target);
    let active;
    const mark = () => {
      const line = (parseFloat(getComputedStyle(targets[0][1]).scrollMarginTop) || 80) + 8;
      let next = targets[0];
      for (const pair of targets) if (pair[1].getBoundingClientRect().top <= line) next = pair;
      if (next[0] === active) return;
      active?.removeAttribute("aria-current");
      active = next[0];
      active.setAttribute("aria-current", "true");
      const bar = aside.querySelector("ul");
      if (bar && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = active.parentElement.offsetLeft - bar.offsetLeft - 16;
    };
    let queued = false;
    window.addEventListener(
      "scroll",
      () => {
        if (queued) return;
        queued = true;
        requestAnimationFrame(() => {
          queued = false;
          mark();
        });
      },
      { passive: true }
    );
    mark();
    return main;
  };

  const apiPage = () => {
    const tags = document.querySelector("main .api-nav");
    const sections = [...document.querySelectorAll("main > section.band[id^='tag-']")];
    if (!tags || !sections.length || document.querySelector(".side-layout")) return;
    const aside = make("nav", { className: "side-nav", ariaLabel: "API sections" });
    aside.append(make("p", { className: "side-title" }, "Endpoints"));
    const list = make("ul");
    for (const section of sections) {
      const title = section.querySelector("h2")?.textContent.trim() || section.id;
      const count = section.querySelectorAll(".api-op").length;
      const item = make("li");
      const link = make("a", { href: `#${section.id}` }, title);
      if (count) link.append(make("span", { className: "side-count" }, String(count)));
      item.append(link);
      list.append(item);
    }
    aside.append(list);
    tags.hidden = true;
    sideLayout(aside, sections);
  };

  const roundFour = () => {
    for (const more of document.querySelectorAll("main .roadmap-column .roadmap-more")) {
      const items = [...more.closest(".roadmap-column").querySelectorAll(".roadmap-item")];
      const first = items.find((item) => item.hidden);
      more.addEventListener("click", () => {
        for (const item of items) item.hidden = false;
        more.remove();
        first?.querySelector("a")?.focus();
      });
    }
    for (const para of document.querySelectorAll("main p")) {
      if (para.querySelectorAll("a").length >= 3 && (para.textContent.match(/ · /g) || []).length >= 2) para.classList.add("dot-links");
    }
    for (const block of document.querySelectorAll("main .tool-code .code-block")) {
      if (block.dataset.fade) continue;
      block.dataset.fade = "1";
      const update = () => block.classList.toggle("is-clipped", block.scrollHeight - block.scrollTop - block.clientHeight > 4);
      block.addEventListener("scroll", update, { passive: true });
      new MutationObserver(update).observe(block, { childList: true, characterData: true, subtree: true });
      update();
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
      setTimeout(() => (live.textContent = done ? "Copied" : "Couldn't copy. Select the text and copy it instead."), 50);
      button.textContent = done ? "Copied" : "Couldn't copy";
      setTimeout(() => (button.textContent = "Copy"), done ? 1600 : 3000);
    });
    return button;
  };

  const roundSix = () => {
    for (const pre of document.querySelectorAll("main pre:is(.help-code, .api-code)")) {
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

  const run = () => {
    if (document.documentElement.dataset.look !== "new") return;
    planPicker();
    listFilter();
    toolsCheck();
    linkRows();
    roundThree();
    roundFour();
    if (location.pathname === "/docs/api") apiPage();
    roundFive();
    roundSix();
    requestAnimationFrame(() => {
      for (const node of document.querySelectorAll("main.hero-light > :is(section, .band, .grid, .panel)")) {
        if (node.getBoundingClientRect().top < innerHeight) node.setAttribute("data-seen", "");
      }
    });
  };

  const start = () => {
    try {
      run();
    } finally {
      document.documentElement.classList.add("nl-ready");
    }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
})();
