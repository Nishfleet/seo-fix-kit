(() => {
  const GROUPS = [
    [
      "Audits and reports",
      [
        "Pages per standard audit",
        "Score and problem counts",
        "Every problem with its page",
        "How long reports are kept",
        "Real-browser audit",
        "Compare any two kept reports",
        "Score trend",
        "Sites you can add",
        "Large rendered crawls"
      ]
    ],
    [
      "Fixes",
      ["Fix files", "Guided repair pass", "One-click fixes", "Fixes opened as a GitHub pull request"]
    ],
    ["Monitoring", ["Weekly reruns", "Downtime alerts", "Alerts in Slack"]],
    ["AI and keywords", ["AI answer tracking", "Daily keywords", "Backlinks"]],
    ["Agency", ["Your logo", "Lead-capture audit widget", "Custom report domains", "Teammates"]],
    ["Connections", ["Search Console", "Bing Webmaster Tools", "API, MCP server", "Webhooks"]]
  ];

  const make = (tag, props = {}, text = "") => {
    const el = Object.assign(document.createElement(tag), props);
    if (text) el.textContent = text;
    return el;
  };

  const groupCompare = (table) => {
    const body = table.tBodies[0];
    if (!body || table.dataset.grouped) return;
    const columns = table.tHead.rows[0].cells.length;
    const rows = [...body.rows];
    const label = (row) => row.cells[0].textContent.trim();
    const used = new Set();
    const groups = GROUPS.map(([title, prefixes]) => {
      const picked = [];
      for (const prefix of prefixes) {
        const row = rows.find((item) => !used.has(item) && label(item).startsWith(prefix));
        if (row) {
          used.add(row);
          picked.push(row);
        }
      }
      return [title, picked];
    });
    const rest = rows.filter((row) => !used.has(row));
    if (rest.length) groups.push(["More", rest]);
    for (const [title, picked] of groups) {
      if (!picked.length) continue;
      const tbody = make("tbody", { className: "compare-group" });
      const head = make("tr");
      head.append(make("th", { scope: "colgroup", colSpan: columns }, title));
      tbody.append(head, ...picked);
      table.append(tbody);
    }
    body.remove();
    table.dataset.grouped = "true";
  };

  const labelPrices = (table) => {
    const cards = [...document.querySelectorAll(".plans .plan")];
    [...table.tHead.rows[0].cells].slice(1).forEach((cell, index) => {
      const price = cell.querySelector("span");
      const cadence = cards[index]?.querySelector(".plan-price span")?.textContent || "";
      if (!price || !/\d/.test(price.textContent)) return;
      if (/month/i.test(cadence)) price.textContent = `${price.textContent.trim()} a month`;
      else if (/one-time|once/i.test(cadence)) price.textContent = `${price.textContent.trim()} once`;
      else if (/year/i.test(cadence)) price.textContent = `${price.textContent.trim()} a year`;
    });
  };

  const addPicker = (table) => {
    const names = [...table.tHead.rows[0].cells].slice(1).map((cell) => cell.firstChild.textContent.trim());
    if (!names.length) return;
    const featured = [...document.querySelectorAll(".plans .plan")].findIndex((plan) =>
      plan.classList.contains("featured")
    );
    const picker = make("div", { className: "compare-picker", role: "group" });
    picker.setAttribute("aria-label", "Show one plan");
    const show = (index) => {
      for (const row of table.rows) {
        if (row.cells.length === 1) continue;
        [...row.cells].forEach((cell, at) => cell.classList.toggle("compare-off", at > 0 && at !== index + 1));
      }
      [...picker.children].forEach((button, at) => button.setAttribute("aria-pressed", String(at === index)));
    };
    names.forEach((name, index) => {
      const button = make("button", { type: "button" }, name);
      button.addEventListener("click", () => show(index));
      picker.append(button);
    });
    table.before(picker);
    show(featured >= 0 ? featured : 0);
  };

  const moveTrial = () => {
    const steps = document.querySelector(".plans .trial-timeline");
    if (!steps) return;
    const note = steps.nextElementSibling?.classList.contains("plan-annual") ? steps.nextElementSibling : null;
    const strip = make("section", { className: "trial-strip" });
    strip.setAttribute("aria-label", steps.getAttribute("aria-label") || "Free trial");
    strip.append(make("p", { className: "trial-strip-title" }, steps.getAttribute("aria-label") || ""), steps);
    if (note) strip.append(note);
    document.querySelector(".plans").after(strip);
  };

  const shortenButtons = () => {
    for (const button of document.querySelectorAll(".plans .plan .btn")) {
      if (button.textContent.trim() === "Choose Agency Workspace") button.textContent = "Choose Agency";
    }
  };

  const caseFigure = () => {
    const title = document.getElementById("case-title");
    const match = title?.textContent.match(/(\d+) to (\d+)/);
    if (!match || title.parentElement.querySelector(".case-figure")) return;
    const figure = make("p", { className: "case-figure" });
    figure.setAttribute("aria-hidden", "true");
    figure.append(make("span", {}, match[1]), make("span", { className: "case-arrow" }, "→"), make("span", {}, match[2]));
    title.before(figure);
    title.parentElement.classList.add("case-band");
  };


  const fold = (title, nodes, extra) => {
    const details = make("details", { className: "fold" });
    details.append(make("summary", {}, title), ...nodes);
    if (extra) details.append(extra);
    return details;
  };

  const caseStudy = () => {
    const panels = [...document.querySelectorAll("main .panel.score")];
    if (panels.length !== 3) return;
    const changed = [...document.querySelectorAll("main section > h2")].find((h) => h.textContent.trim() === "What changed");
    const items = changed ? [...changed.parentElement.querySelectorAll("li")] : [];
    const first = panels[0].querySelector("p")?.textContent.match(/(\d+) problems/);
    const notes = [first ? `The first audit found ${first[1]} problems.` : "", ...items.map((li) => li.textContent.trim())];
    panels.forEach((panel, index) => {
      if (notes[index]) panel.append(make("p", { className: "step-change" }, notes[index]));
    });
    if (items.length === 2) changed.parentElement.hidden = true;
    const receipt = document.querySelector("main .receipt");
    const boundary = document.querySelector("main .boundary");
    const end = document.querySelector("main .site-cta");
    if (receipt && end) end.before(fold("Case details", [receipt]));
    if (boundary && end) {
      const heading = boundary.querySelector("h2");
      end.before(fold(heading?.textContent.trim() || "What this case study does not claim", [boundary]));
      if (heading) heading.hidden = true;
    }
    document.querySelector("main .grid")?.classList.add("score-steps");
  };

  const loopMap = (step) => {
    const map = make("div", { className: "loop-map" });
    map.setAttribute("aria-hidden", "true");
    for (let i = 0; i < 72; i += 1) {
      const row = Math.floor(i / 18);
      let state = (i * 7) % 5 === 0 ? "warn" : (i * 11) % 6 === 0 ? "notice" : "fine";
      if (row === 0) state = step === 2 ? "bad" : step === 3 ? "fixed" : "bad";
      if (row === 1 && i % 4 === 0) state = step === 3 ? "fixed" : "bad";
      if (step === 2 && row !== 0) state = "dim";
      map.append(make("i", { className: `sq-${state}` }));
    }
    return map;
  };

  const howItWorks = () => {
    const loop = [...document.querySelectorAll("main .band > h2")].find((h) => h.textContent.trim() === "The audit loop");
    if (!loop) return;
    loop.parentElement.classList.add("loop-band");
    loop.parentElement.querySelectorAll(".panel").forEach((panel, index) => panel.prepend(loopMap(index + 1)));
    const bands = [...document.querySelectorAll("main .band")].filter((band) =>
      /^Compared with/.test(band.querySelector("h2")?.textContent.trim() || "")
    );
    const end = document.querySelector("main .site-cta");
    if (!bands.length || !end) return;
    const more = make("p", { className: "fold-link" });
    more.append(make("a", { href: "/vs" }, "All comparisons with other SEO tools"));
    end.before(fold(`How SEO Fix Kit compares with other tools (${bands.length - 1})`, bands, more));
  };

  const ROWS = [
    ["Main heading", "Missing", "Present"],
    ["Words on the page", "41", "1,284"],
    ["Title", "Present", "Present"],
    ["Internal links", "3", "48"],
    ["Price in the schema", "Missing", "Missing"]
  ];

  const checkExample = () => {
    const form = document.querySelector("main .check-form");
    const grid = document.querySelector('main section.grid[aria-label="What the check returns"]');
    if (!form || document.querySelector(".check-example")) return;
    const card = make("section", { className: "check-example" });
    card.setAttribute("aria-label", "Example result");
    card.append(
      make("p", { className: "check-example-label" }, "Example result · a product page built with JavaScript"),
      make("h2", {}, "What a simple crawler reads, next to what the browser shows")
    );
    const table = make("table");
    const head = make("tr");
    head.append(make("th"), make("th", { scope: "col" }, "Raw HTML"), make("th", { scope: "col" }, "Real browser"));
    table.append(make("thead"), make("tbody"));
    table.tHead.append(head);
    for (const [label, raw, real] of ROWS) {
      const row = make("tr");
      const bad = (value) => (value === "Missing" || value === "41" || value === "3" ? "is-bad" : "");
      row.append(
        make("th", { scope: "row" }, label),
        make("td", { className: bad(raw) }, raw),
        make("td", { className: real === "Missing" ? "is-bad" : "" }, real)
      );
      table.tBodies[0].append(row);
    }
    card.append(
      table,
      make(
        "p",
        { className: "check-example-note" },
        "Two warnings a raw-HTML scanner would raise are false alarms here. One real problem is left: the price is missing from the schema, with the fix and the markup to add."
      )
    );
    if (grid) {
      grid.before(card);
      grid.classList.add("check-facts");
    } else form.closest("section").after(card);
  };

  const run = () => {
    if (document.documentElement.dataset.look !== "new") return;
    const table = document.querySelector("table.compare");
    if (table) {
      groupCompare(table);
      labelPrices(table);
      addPicker(table);
    }
    if (document.querySelector(".plans")) {
      moveTrial();
      shortenButtons();
    }
    caseFigure();
    caseStudy();
    howItWorks();
    checkExample();
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
})();
