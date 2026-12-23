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

  const PLAIN_CHANGES = [
    "Fix 1: faster fonts and styles, clearer headings, and contact details search engines can read.",
    "Fix 2: a security header that tells browsers to always use the secure address."
  ];

  const caseStudy = () => {
    const panels = [...document.querySelectorAll("main .panel.score")];
    if (panels.length !== 3) return;
    const changed = [...document.querySelectorAll("main section > h2")].find((h) => h.textContent.trim() === "What changed");
    const items = changed ? [...changed.parentElement.querySelectorAll("li")] : [];
    const first = panels[0].querySelector("p")?.textContent.match(/(\d+) problems/);
    const plain = items.length === 2 ? PLAIN_CHANGES : items.map((li) => li.textContent.trim());
    const notes = [first ? `The first audit found ${first[1]} problems.` : "", ...plain];
    panels.forEach((panel, index) => {
      if (notes[index]) panel.append(make("p", { className: "step-change" }, notes[index]));
    });
    const receipt = document.querySelector("main .receipt");
    const boundary = document.querySelector("main .boundary");
    const end = document.querySelector("main .site-cta");
    if (items.length === 2 && end) {
      const section = changed.parentElement;
      changed.hidden = true;
      end.before(fold("What each fix changed, in technical terms", [section]));
    }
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
    ["Main heading", "Missing", "Present", "False alarm", "ok"],
    ["Words on the page", "41", "1,284", "False alarm", "ok"],
    ["Internal links", "3", "48", "False alarm", "ok"],
    ["Title", "Present", "Present", "No problem", "ok"],
    ["Price in the schema", "Missing", "Missing", "Real problem", "bad"]
  ];

  const verdictClass = (verdict) =>
    `verdict verdict-${verdict === "Real problem" ? "bad" : verdict === "False alarm" ? "alarm" : "ok"}`;

  const exampleCard = ({ label, title, heads, rows, note }) => {
    const card = make("section", { className: "check-example" });
    card.setAttribute("aria-label", "Example result");
    card.append(make("p", { className: "check-example-label" }, label), make("h2", {}, title));
    const table = make("table");
    const head = make("tr");
    const corner = make("th", { scope: "col" });
    corner.append(make("span", { className: "sr-only" }, "What was checked"));
    head.append(corner, ...heads.map((text) => make("th", { scope: "col" }, text)));
    table.append(make("thead"), make("tbody"));
    table.tHead.append(head);
    for (const [name, ...cells] of rows) {
      const verdict = cells.pop();
      const row = make("tr");
      row.append(make("th", { scope: "row" }, name));
      cells.forEach((text, index) => {
        const last = index === cells.length - 1;
        const muted = !last && cells.length > 1 && text !== cells[cells.length - 1];
        const cell = make("td", { className: last && verdict === "Real problem" ? "is-bad" : muted ? "is-raw" : "" }, text);
        cell.dataset.head = heads[index];
        row.append(cell);
      });
      row.append(make("td", { className: verdictClass(verdict) }, verdict));
      table.tBodies[0].append(row);
    }
    const scroll = make("div", { className: "check-example-scroll" });
    scroll.append(table);
    card.append(scroll, make("p", { className: "check-example-note" }, note));
    return card;
  };

  const checkExample = () => {
    const form = document.querySelector("main .check-form");
    const grid = document.querySelector('main section.grid[aria-label="What the check returns"]');
    if (!form || document.querySelector(".check-example")) return;
    const card = exampleCard({
      label: "Example result · a product page built with JavaScript",
      title: "What a simple crawler reads, next to what the browser shows",
      heads: ["Raw HTML", "Real browser", "Verdict"],
      rows: ROWS.map(([name, raw, real, verdict]) => [name, raw, real, verdict]),
      note: "A raw-HTML scanner would raise three warnings here: no heading, too few words and too few links. The real browser shows all three are false alarms. One real problem is left: the price is missing from the schema, and the check gives the markup to add."
    });
    if (grid) {
      grid.before(card);
      grid.classList.add("check-facts");
    } else form.closest("section").after(card);
  };

  const checkNote = () => {
    const note = document.querySelector("main .check-form .form-note, main .form-note");
    const faq = document.querySelector("main .faq");
    if (!note || !faq || note.dataset.short) return;
    const item = make("details");
    item.append(make("summary", {}, "Are there limits on how often I can check?"), make("p", {}, note.textContent.trim()));
    faq.append(item);
    note.textContent = "Public pages only, one at a time.";
    note.dataset.short = "true";
  };

  const CHECK_GROUPS = [
    ["Free check", "One public page in a real browser. No account, nothing stored."],
    ["Site audits", "Up to 1,000 pages on a site you have verified, with a sitemap of up to 50,000 addresses."],
    ["What is checked", "Rendered pages, links, duplicates, load times, WordPress and online stores, and AI answer readiness."],
    ["Repair queue and API", "Every problem with its evidence, a fix, an approval step and a rerun, with an API and webhooks for all of it."]
  ];

  const methodologyGroups = () => {
    const heading = [...document.querySelectorAll("main .band > h2")].find((h) => h.textContent.trim() === "What it checks today");
    const list = heading?.parentElement.querySelector(".check-list");
    if (!list || heading.parentElement.querySelector(".check-groups")) return;
    const groups = make("dl", { className: "check-groups" });
    for (const [name, text] of CHECK_GROUPS) {
      const item = make("div");
      item.append(make("dt", {}, name), make("dd", {}, text));
      groups.append(item);
    }
    list.before(groups);
    groups.after(fold("The full list", [list]));
    const ai = document.getElementById("ai");
    const aiList = ai?.querySelector(".check-list");
    if (!aiList) return;
    const lede = make("p", { className: "ai-lede" });
    lede.append(
      make("strong", {}, "No AI decides what is wrong. "),
      document.createTextNode("Every problem comes from a fixed, published check run on your rendered pages, with the evidence attached.")
    );
    aiList.before(lede);
    lede.after(fold("Where else we use AI", [aiList]));
  };

  const hero = () => document.querySelector("main > section.hero");

  const bandByTitle = (pattern) =>
    [...document.querySelectorAll("main > section.band")].filter((band) =>
      pattern.test(band.querySelector("h2")?.textContent.trim() || "")
    );

  const foldBands = (title, bands) => {
    if (!bands.length) return;
    const anchor = bands[bands.length - 1].nextElementSibling;
    const details = fold(title, bands);
    if (anchor) anchor.before(details);
    else document.querySelector("main").append(details);
  };

  const setLead = (text) => {
    const lead = hero()?.querySelector(".lead");
    if (lead) lead.textContent = text;
  };

  const stackTable = (table) => {
    if (!table?.tHead) return;
    const heads = [...table.tHead.rows[0].cells].map((cell) => cell.textContent.trim());
    for (const row of table.tBodies[0]?.rows || []) {
      [...row.cells].forEach((cell, index) => {
        if (index > 0 && cell.colSpan === 1) cell.dataset.head = heads[index];
      });
    }
    table.classList.add("stack-table");
  };

  const smallBusiness = () => {
    const start = hero();
    if (!start || document.querySelector(".check-example")) return;
    start.after(
      exampleCard({
        label: "Example result · a small furniture shop",
        title: "A checklist says fix it. The page says otherwise.",
        heads: ["A checklist says", "The loaded page shows", "Verdict"],
        rows: [
          ["Home page", "Add a main heading", "“Handmade oak tables”", "False alarm"],
          ["Shop page", "Add more text", "1,284 words", "False alarm"],
          ["Contact page", "Add your opening hours", "Hours shown", "False alarm"],
          ["6 product pages", "Write a meta description", "Missing", "Real problem"]
        ],
        note: "Three of the four items a generic checklist would hand you are already fine once the page loads. The one real problem goes into your report with the pages it affects, a fix and a rerun to confirm it."
      })
    );
  };

  const renderedVsStatic = () => {
    const start = hero();
    const grid = document.querySelector('main section.grid[aria-label^="Raw HTML scanner"]');
    if (!start || !grid || document.querySelector(".split-view")) return;
    const panels = [...grid.querySelectorAll(".panel")];
    const caption = (index) => panels[index]?.querySelector("p")?.textContent.trim() || "";
    const view = make("section", { className: "split-view" });
    view.setAttribute("aria-label", "The same page, read two ways");
    const raw = make("figure", { className: "split-pane split-raw" });
    const code = make("pre");
    code.textContent = '<body>\n  <div id="root">\n    Loading…\n  </div>\n  <script src="/app.js"></script>\n</body>';
    const verdict = (tone, text) => make("p", { className: `split-verdict ${verdictClass(tone)}` }, text);
    raw.append(
      make("p", { className: "split-title" }, "Raw HTML, what a scanner and most AI crawlers read"),
      code,
      make("figcaption", {}, caption(0)),
      verdict("Real problem", "Most AI crawlers: nothing to read or quote")
    );
    const real = make("figure", { className: "split-pane split-real" });
    const page = make("div", { className: "split-page" });
    page.setAttribute("aria-hidden", "true");
    page.append(
      make("span", { className: "split-nav" }),
      make("strong", {}, "Handmade oak tables"),
      make("span", { className: "split-line" }),
      make("span", { className: "split-line" }),
      make("span", { className: "split-line short" }),
      make("span", { className: "split-links" })
    );
    real.append(
      make("p", { className: "split-title" }, "Real browser, what a visitor and Googlebot see"),
      page,
      make("figcaption", {}, caption(1)),
      verdict("No problem", "Google and visitors: fine")
    );
    view.append(
      raw,
      real,
      make(
        "p",
        { className: "split-note" },
        "So the scanner’s three warnings are false alarms for Google, and the page stays invisible to most AI crawlers until its content is in the raw HTML. The repair queue gets that one real problem."
      )
    );
    stackTable(document.querySelector("main .table-scroll table"));
    setLead(
      "Raw-HTML scanners flag problems on JavaScript sites that aren’t there, and most AI crawlers read that same raw HTML. SEO Fix Kit compares it with the page a real browser shows, and queues a fix only when something is actually wrong."
    );
    grid.before(view);
    grid.style.display = "none";
    foldBands("How it compares with free static-vs-rendered checkers", bandByTitle(/^Compared with/));
  };

  const aiReadiness = () => {
    const start = hero();
    if (!start || document.querySelector(".check-example")) return;
    setLead(
      "AI answers start with pages an engine can read. SEO Fix Kit checks your rendered pages, schema, links and sitemap, and ranks the problems by the traffic behind them."
    );
    start.after(
      exampleCard({
        label: "Example result · a product page",
        title: "Can an answer engine use this page?",
        heads: ["What the page has", "Verdict"],
        rows: [
          ["Content depth", "1,284 words after loading", "No problem"],
          ["Schema", "Product, no Organization", "Real problem"],
          ["Canonical and links", "One canonical, 48 links", "No problem"],
          ["Structure", "One heading, clear sections", "No problem"],
          ["Sitemap and llms.txt", "In the sitemap, no llms.txt", "No problem"]
        ],
        note: "Readiness is worked out from the rendered page. llms.txt is optional, so its absence is not a problem. With Search Console connected, problems on pages with more clicks come first."
      })
    );
    foldBands(
      "How it compares with other AI tools and studies",
      bandByTitle(/^(Compared with|On "technical readiness)/)
    );
  };

  const shopify = () => {
    const start = hero();
    if (!start || document.querySelector(".store-chart")) return;
    const found = [];
    for (const el of document.querySelectorAll("main h3, main :is(p, li) > strong:first-child")) {
      const text = el.textContent.trim();
      const match = text.match(/^(.*?)(?:\s+—|:)\s+(\d+) of 26/);
      if (!match) continue;
      found.push([match[1].trim(), Number(match[2])]);
      if (el.children.length === 0) el.textContent = text.replace(" — ", ": ");
    }
    if (found.length < 4) return;
    const lead = start.querySelector(".lead");
    if (lead)
      lead.textContent = lead.textContent
        .replace("On 2026-11-12", "On 12 Nov 2026")
        .replace(" and the fix — no store is named,", " and the fix. No store is named,");
    const rows = found.sort((a, b) => b[1] - a[1]).slice(0, 8);
    const chart = make("section", { className: "store-chart" });
    chart.setAttribute("aria-label", "How many of 26 stores had each problem");
    chart.append(
      make("p", { className: "check-example-label" }, "26 public Shopify stores, audited 12 Nov 2026"),
      make("h2", {}, "How many stores had each problem")
    );
    const list = make("ol");
    for (const [name, count] of rows) {
      const item = make("li");
      const squares = make("span", { className: "store-squares" });
      squares.setAttribute("aria-hidden", "true");
      for (let i = 0; i < 26; i += 1) squares.append(make("i", { className: i < count ? "on" : "" }));
      item.append(make("span", { className: "store-name" }, name), squares, make("span", { className: "store-count" }, `${count} of 26`));
      list.append(item);
    }
    chart.append(list, make("p", { className: "check-example-note" }, "One square per store. Each count, with the evidence and the fix, is further down this page."));
    start.after(chart);
  };

  const agencies = () => {
    const start = hero();
    if (!start || document.querySelector(".client-report")) return;
    const card = make("section", { className: "client-report" });
    card.setAttribute("aria-label", "Example client report");
    const top = make("div", { className: "client-report-top" });
    top.append(make("span", { className: "client-logo" }, "Your logo"), make("span", { className: "client-domain" }, "reports.youragency.com"));
    const score = make("div", { className: "client-score" });
    score.append(
      make("p", { className: "check-example-label" }, "fernwaysupply.example · rerun 18 Dec"),
      make("p", { className: "client-figure" }, "71 → 82"),
      make("p", {}, "Three fixes shipped and confirmed by a fresh audit of the live pages.")
    );
    const fixes = make("ul", { className: "client-fixes" });
    for (const [text, gain] of [
      ["Product pages: price added to the schema", "+5"],
      ["Collections: one main heading per page", "+4"],
      ["Home: faster fonts and styles", "+2"]
    ]) {
      const li = make("li");
      li.append(make("span", { className: "client-fixed" }, "Fixed"), make("span", {}, text), make("span", { className: "client-gain" }, gain));
      fixes.append(li);
    }
    card.append(top, score, fixes, make("p", { className: "check-example-note" }, "Example report. Client reports, share links and PDFs carry your logo and colours."));
    start.after(card);
  };

  const about = () => {
    const start = hero();
    if (!start || document.querySelector(".about-proof")) return;
    const band = make("section", { className: "about-proof" });
    band.setAttribute("aria-label", "Our first repair");
    const figure = make("p", { className: "client-figure" });
    figure.append(make("span", {}, "85"), make("span", { className: "about-step" }, " → 99 → "), make("span", {}, "100"));
    const text = make("p", {}, "Our first repair was on our founder’s own site: 7 problems to 0 in two fixes, each confirmed by a rerun of the same audit. ");
    text.append(make("a", { href: "/proof" }, "Read the case study"));
    band.append(make("p", { className: "check-example-label" }, "tinystudio.in · the first site we fixed"), figure, text);
    start.after(band);
  };

  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  const statusPage = () => {
    const time = document.querySelector("main .status-head time[datetime]");
    const when = time && new Date(time.getAttribute("datetime"));
    if (!when || Number.isNaN(when.getTime())) return;
    const pad = (value) => String(value).padStart(2, "0");
    time.textContent = `Checked ${when.getUTCDate()} ${MONTHS[when.getUTCMonth()]}, ${pad(when.getUTCHours())}:${pad(when.getUTCMinutes())} UTC`;
  };

  const PRIVACY_GROUPS = [
    ["What we store", /^We store your email/],
    ["Cookies and browser storage", /^Cookies and local browser storage/],
    ["Processors and AI", /^Processors we use/],
    ["Data we read and accounts you connect", /^Public data we read/]
  ];

  const privacyHeadings = (main) => {
    const list = main.querySelector(":scope > ul");
    if (!list || location.pathname.replace(/\/$/, "") !== "/privacy") return;
    const items = [...list.children];
    let current = null;
    let anchor = list;
    for (const item of items) {
      const group = PRIVACY_GROUPS.find(([, pattern]) => pattern.test(item.textContent.trim()));
      if (group || !current) {
        const heading = make("h2", { className: "legal-subhead" }, group ? group[0] : "");
        current = make("ul");
        anchor.after(heading, current);
        anchor = current;
      }
      current.append(item);
    }
    list.remove();
  };

  const legalPage = () => {
    const main = document.querySelector("main");
    if (!main.classList.contains("legal-page")) privacyHeadings(main);
    const headings = [...main.querySelectorAll(":scope > h2")];
    if (headings.length < 3 || main.classList.contains("legal-page")) return;
    const toc = make("nav", { className: "legal-toc" });
    toc.setAttribute("aria-label", "On this page");
    toc.append(make("p", {}, "On this page"));
    const list = make("ol");
    headings.forEach((heading, index) => {
      if (!heading.id) heading.id = `section-${index + 1}`;
      const item = make("li");
      item.append(make("a", { href: `#${heading.id}` }, heading.textContent.trim()));
      list.append(item);
    });
    toc.append(list);
    const body = make("div", { className: "legal-body" });
    body.append(...[...main.childNodes]);
    main.append(body, toc);
    main.classList.add("legal-page");
  };

  const SUPPORT_LINKS = [
    ["Billing", "Change plan, card or invoices", "/docs/billing"],
    ["Refunds", "What can be refunded, and how", "/docs/refunds"],
    ["An email didn’t arrive", "Sign-in links and codes", "/docs/sign-in"],
    ["Delete my account", "And download your data first", "/docs/delete-account"]
  ];

  const supportPage = () => {
    const main = document.querySelector("main");
    const title = main?.querySelector(":scope > h1");
    const intro = title?.nextElementSibling;
    if (!title || !intro || main.querySelector(".support-top")) return;
    const top = make("section", { className: "support-top" });
    top.setAttribute("aria-label", "Contact and common questions");
    const contact = make("div", { className: "support-contact" });
    contact.append(
      make("p", { className: "check-example-label" }, "Contact us"),
      make("a", { className: "support-mail", href: "mailto:support@seofixkit.com" }, "support@seofixkit.com")
    );
    intro.hidden = true;
    contact.append(
      make(
        "p",
        { className: "support-intro" },
        "A person replies within one business day, and the same business day on paid plans. You can also reply to any SEO Fix Kit email."
      )
    );
    const links = make("ul", { className: "support-links" });
    for (const [name, line, href] of SUPPORT_LINKS) {
      const item = make("li");
      const link = make("a", { href });
      link.append(make("strong", {}, name), make("span", {}, line));
      item.append(link);
      links.append(item);
    }
    top.append(contact, links);
    title.after(top);
    if (!main.querySelector(".site-cta")) {
      const closer = make("section", { className: "site-cta support-closer" });
      closer.dataset.theme = "dark";
      closer.setAttribute("aria-labelledby", "support-closer-title");
      const heading = make("h2", { id: "support-closer-title" }, "Still need a hand?");
      const actions = make("div", { className: "site-cta-actions" });
      actions.append(
        make("a", { className: "btn btn-primary btn-lg", href: "mailto:support@seofixkit.com" }, "Email support"),
        make("a", { className: "btn btn-secondary btn-lg", href: "/docs" }, "Browse help articles")
      );
      closer.append(
        heading,
        make("p", {}, "A person replies within one business day, and the same business day on paid plans."),
        actions
      );
      main.append(closer);
    }
  };

  const filterBox = (label, items, textOf) => {
    const box = make("div", { className: "list-filter" });
    const input = make("input", { type: "search", placeholder: label, className: "field" });
    input.setAttribute("aria-label", label);
    const empty = make("p", { className: "list-filter-empty", hidden: true }, "Nothing matches. Try another word.");
    const live = make("p", { className: "sr-only", role: "status" });
    input.addEventListener("input", () => {
      const query = input.value.trim().toLowerCase();
      let shown = 0;
      for (const item of items) {
        const hit = !query || textOf(item).toLowerCase().includes(query);
        item.hidden = !hit;
        if (hit) shown += 1;
      }
      for (const group of document.querySelectorAll("main [data-filter-group]")) {
        group.hidden = ![...group.querySelectorAll("[data-filter-item]")].some((item) => !item.hidden);
      }
      empty.hidden = shown > 0;
      live.textContent = !query ? "" : shown ? `${shown} ${shown === 1 ? "match" : "matches"}` : "Nothing matches";
    });
    box.append(input, empty, live);
    return box;
  };

  const rowsFromCards = (grid, extra) => {
    const list = make("ul", { className: "row-list" });
    for (const card of [...grid.querySelectorAll("a.card")]) {
      const item = make("li");
      item.dataset.filterItem = "";
      const link = make("a", { href: card.href });
      const name = card.querySelector("h3")?.textContent.trim() || "";
      const line = card.querySelector("p")?.textContent.trim() || "";
      const tag = card.querySelector(".growth-tag, .tag")?.textContent.trim() || "";
      link.append(make("strong", {}, name), make("span", {}, line));
      const label = tag === "Switching on soon" ? "Coming soon" : tag;
      if (label && extra) link.append(make("em", {}, label));
      item.append(link);
      list.append(item);
    }
    grid.replaceWith(list);
    return list;
  };

  const toolsPage = () => {
    const start = document.querySelector("main .tools-start");
    if (!start || document.querySelector(".tools-check")) return;
    const check = make("form", { className: "tools-check", action: "/check", method: "get" });
    check.append(make("label", { htmlFor: "tools-check-url" }, "Free page check: see a page the way a browser does"));
    const row = make("div", { className: "tools-check-row" });
    row.append(
      make("input", { id: "tools-check-url", name: "url", type: "text", inputMode: "url", autocapitalize: "off", spellcheck: false, autocomplete: "url", className: "field", placeholder: "example.com/about" }),
      make("button", { className: "btn btn-primary", type: "submit" }, "Check this page")
    );
    check.append(row);
    const field = row.querySelector("input");
    const note = make("p", { className: "field-error", id: "tools-check-error", role: "alert" });
    note.hidden = true;
    check.append(note);
    check.addEventListener("submit", (event) => {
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
    const groups = [...document.querySelectorAll("main .tools-category")];
    const seen = new Set();
    const items = [];
    for (const group of groups) {
      group.dataset.filterGroup = "";
      const grid = group.querySelector(".tool-grid");
      if (!grid) continue;
      for (const card of grid.querySelectorAll("a.card")) seen.add(card.getAttribute("href"));
      items.push(...rowsFromCards(grid, false).children);
    }
    const others = [...start.querySelectorAll("a.card")].filter((card) => !seen.has(card.getAttribute("href")) && !/\/check$/.test(card.getAttribute("href")));
    start.replaceWith(check);
    if (others.length) {
      const grid = make("div");
      grid.append(...others);
      groups[0]?.append(grid);
      items.push(...rowsFromCards(grid, false).children);
    }
    check.after(filterBox("Find a tool", items, (item) => item.textContent));
  };

  const integrationsPage = () => {
    const sections = [...document.querySelectorAll("main .growth-section")];
    if (!sections.length || document.querySelector(".list-filter")) return;
    const items = [];
    const chips = make("div", { className: "group-chips", role: "group" });
    chips.setAttribute("aria-label", "Show a group");
    const pick = (target) => {
      for (const section of sections) section.classList.toggle("is-off", Boolean(target) && section !== target);
      [...chips.children].forEach((chip) => chip.setAttribute("aria-pressed", String(chip.dataset.target === (target?.id || ""))));
    };
    const all = make("button", { type: "button" }, "All");
    all.dataset.target = "";
    all.addEventListener("click", () => pick(null));
    chips.append(all);
    sections.forEach((section, index) => {
      section.dataset.filterGroup = "";
      if (!section.id) section.id = `group-${index + 1}`;
      const grid = section.querySelector(".growth-grid");
      if (grid) items.push(...rowsFromCards(grid, true).children);
      const chip = make("button", { type: "button" }, section.querySelector("h2")?.textContent.trim() || "");
      chip.dataset.target = section.id;
      chip.addEventListener("click", () => pick(section));
      chips.append(chip);
    });
    const tools = make("div", { className: "list-tools" });
    const box = filterBox("Find a tool you use", items, (item) => item.textContent);
    tools.append(box, chips);
    sections[0].before(tools);
    pick(null);
    const search = box.querySelector("input");
    search.addEventListener("input", () => pick(null), true);
    for (const chip of [...chips.children].slice(1)) {
      chip.addEventListener("click", () => {
        const shown = items.filter((item) => !item.hidden && !item.closest(".is-off")).length;
        box.querySelector(".list-filter-empty").hidden = shown > 0;
        box.querySelector("[role='status']").textContent = `${chip.textContent}: ${shown} ${shown === 1 ? "integration" : "integrations"}`;
      });
    }
  };

  const comparePage = () => {
    const table = document.querySelector("main table.view-compare");
    if (!table || document.querySelector(".compare-blocks")) return;
    const sections = [...document.querySelectorAll("main .growth-section")];
    const cards = new Map([...document.querySelectorAll("main .growth-grid a.card")].map((card) => [card.getAttribute("href"), card]));
    const switches = new Map(
      [...document.querySelectorAll('main a[href*="#switching"]')].map((link) => [link.getAttribute("href").split("#")[0], link])
    );
    const list = make("ol", { className: "compare-blocks" });
    for (const row of table.tBodies[0].rows) {
      const link = row.cells[0].querySelector("a");
      if (!link) continue;
      const href = link.getAttribute("href");
      const item = make("li");
      const head = make("div", { className: "compare-block-head" });
      head.append(make("h3", {}, ""));
      head.firstChild.append(make("a", { href }, link.textContent.trim()));
      const verdict = cards.get(href)?.querySelector("p")?.textContent.trim();
      if (verdict) head.append(make("p", {}, verdict));
      const facts = make("dl");
      const fact = (name, value) => {
        const box = make("div");
        box.append(make("dt", {}, name), make("dd", {}, value));
        facts.append(box);
      };
      fact(`${link.textContent.trim()} is stronger at`, row.cells[1].textContent.trim());
      fact("SEO Fix Kit is stronger at", row.cells[2].textContent.trim());
      const more = make("p", { className: "compare-block-links" });
      more.append(make("a", { href }, "Full comparison"));
      const switching = switches.get(href);
      if (switching) more.append(document.createTextNode(" · "), make("a", { href: switching.getAttribute("href") }, "Why teams switch"));
      item.append(head, facts, more);
      list.append(item);
    }
    const first = sections[0];
    first.querySelector(".table-scroll").replaceWith(list);
    const heading = first.querySelector("h2");
    if (heading) heading.textContent = "Tool by tool";
    const covered = (section) =>
      [...section.querySelectorAll("a")].every((a) => list.querySelector(`a[href="${a.getAttribute("href")}"]`));
    for (const section of sections.slice(1)) if (covered(section)) section.hidden = true;
  };

  const vsDetailPage = () => {
    const table = document.querySelector("main .band table.view-compare");
    if (!table || document.querySelector(".vs-strengths")) return;
    const ours = "SEO Fix Kit";
    const groups = new Map();
    for (const row of table.tBodies[0]?.rows || []) {
      const tool = row.cells[1]?.textContent.trim();
      const strength = row.cells[0]?.textContent.trim();
      if (!tool || !strength) return;
      if (!groups.has(tool)) groups.set(tool, []);
      groups.get(tool).push(strength);
    }
    if (groups.size !== 2) return;
    const grid = make("div", { className: "vs-strengths" });
    for (const [tool, items] of [...groups].sort(([a], [b]) => (a === ours) - (b === ours))) {
      const box = make("div", { className: tool === ours ? "vs-ours" : "" });
      const list = make("ul");
      items.forEach((item) => list.append(make("li", {}, item)));
      box.append(make("h3", {}, `${tool} is stronger at`), list);
      grid.append(box);
    }
    table.closest(".table-scroll").replaceWith(grid);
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
    const path = location.pathname.replace(/\/$/, "");
    const nav = document.querySelector(".site-header #site-nav");
    const headerCta = document.querySelector(".site-header .header-cta");
    if (nav && headerCta && !nav.querySelector(".nav-cta")) {
      const cta = make("a", { href: headerCta.href, className: "nav-cta" }, headerCta.textContent.trim());
      nav.append(cta);
    }
    if (/^\/docs\/[^/]+$/.test(path)) document.querySelectorAll("main .band > .help-cards").forEach((list) => list.classList.add("related-list"));
    const checkForm = document.querySelector("main #check-form");
    if (checkForm && !checkForm.dataset.inline) {
      checkForm.dataset.inline = "1";
      checkForm.noValidate = true;
      const input = checkForm.querySelector("input");
      const note = make("p", { className: "field-error", id: "url-field-error", role: "alert" });
      note.hidden = true;
      checkForm.querySelector(".row")?.after(note);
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
    const csv = document.querySelector("main pre.growth-preview");
    if (csv && !csv.nextElementSibling?.classList.contains("csv-wrap") && /,/.test(csv.textContent.split("\n")[0])) {
      const rows = csv.textContent
        .trim()
        .split("\n")
        .slice(0, 13)
        .map((line) => [...line.matchAll(/(?:^|,)("(?:[^"]|"")*"|[^,]*)/g)].map((match) => match[1].replace(/^"|"$/g, "").replace(/""/g, '"')));
      if (rows.every((row) => row.length === rows[0].length)) {
        const table = make("table", { className: "csv-table" });
        const head = table.createTHead().insertRow();
        rows[0].forEach((cell) => head.append(make("th", { scope: "col" }, cell)));
        const body = table.createTBody();
        rows.slice(1).forEach((row) => {
          const tr = body.insertRow();
          row.forEach((cell) => tr.append(make("td", {}, cell)));
        });
        const wrap = make("div", { className: "table-scroll csv-wrap" });
        wrap.append(table);
        csv.after(wrap);
        const total = csv.textContent.trim().split("\n").length - 1;
        if (total > rows.length - 1) wrap.after(make("p", { className: "csv-note" }, `First ${rows.length - 1} of ${total} rows. The download has all of them.`));
        csv.hidden = true;
      }
    }
    if (path === "/press" && !document.querySelector(".brand-previews")) {
      const links = [...document.querySelectorAll('main a[href*="/brand/"], main a[href$="/og-image.png"]')];
      if (links.length) {
        const grid = make("ul", { className: "brand-previews" });
        for (const link of links) {
          const item = make("li");
          const card = make("a", { href: link.href, className: /dark/.test(link.href) ? "on-dark" : "" });
          card.append(make("img", { src: link.href, alt: "", loading: "lazy" }), document.createTextNode(link.textContent.trim().replace(/^./, (c) => c.toUpperCase())));
          item.append(card);
          grid.append(item);
        }
        links[0].closest("p, ul, section")?.after(grid);
      }
    }
    if (path === "/ai-prompts") {
      for (const list of document.querySelectorAll("main .band > .check-list")) {
        if (list.classList.contains("prompt-list")) continue;
        list.classList.add("prompt-list");
        for (const item of list.children) {
          const text = item.textContent.trim();
          const button = make("button", { type: "button", className: "prompt-copy" }, "Copy");
          button.setAttribute("aria-label", `Copy: ${text}`);
          button.addEventListener("click", async () => {
            await navigator.clipboard?.writeText(text).catch(() => {});
            button.textContent = "Copied";
            setTimeout(() => (button.textContent = "Copy"), 1600);
          });
          const span = make("span", {}, text);
          item.replaceChildren(span, button);
        }
      }
    }
  };

  const changelogPage = () => {
    for (const week of document.querySelectorAll("main .changelog-week")) {
      if (week.querySelector(".week-top")) continue;
      const lists = [...week.querySelectorAll(".check-list")];
      const first = lists[0]?.querySelectorAll("li");
      if (!first?.length) continue;
      const top = make("ul", { className: "week-top" });
      [...first].slice(0, 3).forEach((li) => top.append(make("li", {}, li.textContent.trim())));
      const total = lists.reduce((sum, list) => sum + list.children.length, 0);
      const rest = [...week.children].filter((child) => child.tagName !== "H2");
      week.querySelector("h2").after(top);
      if (rest.length) top.after(fold(`All changes this week (${total})`, rest));
    }
  };

  const blogPage = () => {
    for (const item of document.querySelectorAll("main .check-list > li")) {
      const time = item.querySelector(":scope > time");
      const link = item.querySelector(":scope > a");
      if (!time || !link || item.classList.contains("post-row")) continue;
      item.classList.add("post-row");
      item.querySelector(":scope > br")?.remove();
      item.prepend(time);
    }
  };

  const DEMO_SECTIONS = 6;
  const demoTone = (score) => (score >= 95 ? "fine" : score >= 90 ? "notice" : "warning");

  const demoPage = () => {
    const intro = document.querySelector(".demo-hero");
    const scoreBox = document.querySelector(".demo-score");
    if (!intro || !scoreBox || document.querySelector(".demo-focal")) return;
    const number = (el) => Number(String(el?.textContent || "").replace(/[^\d.]/g, ""));
    const score = number(scoreBox.querySelector(".demo-score-number"));
    const projection = [...scoreBox.querySelectorAll(":scope > p")]
      .map((item) => item.textContent.match(/top (\d+) items.*from (\d+) to (\d+)/))
      .find(Boolean);
    const steps = [...document.querySelectorAll(".demo-queue > li")]
      .slice(0, projection ? Number(projection[1]) : 0)
      .map((item) => ({
        label: item.querySelector(".demo-queue-head strong")?.textContent.trim() || "",
        gain: Number(item.textContent.match(/\+([\d.]+) pts/)?.[1] || 0)
      }))
      .filter((step) => step.gain > 0);
    if (!Number.isFinite(score) || !projection || !steps.length) return;
    const target = Number(projection[3]);
    const counts = [...scoreBox.querySelectorAll(".demo-counts li")].filter(
      (item) => !item.classList.contains("demo-count-good")
    );
    const ruledOut = scoreBox.querySelector(".demo-count-good");
    const open = counts.reduce((sum, item) => sum + number(item.querySelector("strong")), 0);
    const rerun = document.querySelector(".demo-rerun-metrics div:first-child strong");
    const pages = [...document.querySelectorAll(".demo-page-table tbody tr")].map((row) => ({
      path: row.querySelector("code")?.textContent.trim() || "/",
      score: number(row.cells[1])
    }));

    const card = make("section", { className: "demo-focal" });
    card.setAttribute("aria-labelledby", "demo-focal-title");
    const head = make("div", { className: "demo-focal-head" });
    const title = make(
      "h2",
      { id: "demo-focal-title" },
      `Score after the first ${steps.length === 1 ? "fix" : `${steps.length} fixes`}`
    );
    head.append(title, make("a", { href: "#rerun" }, "Rerun proof"));
    const figure = make("p", { className: "demo-focal-figure" });
    figure.setAttribute("aria-label", `Score ${score} now, about ${target} after these fixes`);
    const arrow = make("span", { className: "demo-focal-arrow" }, "→");
    arrow.setAttribute("aria-hidden", "true");
    figure.append(make("span", {}, String(score)), arrow, make("strong", {}, String(target)));
    const facts = make("p", { className: "demo-focal-facts" });
    facts.append(
      make("strong", {}, open.toLocaleString("en-US")),
      ` open problems: ${counts.map((item) => item.textContent.trim().replace(/\s+/g, " ")).join(" · ")}`
    );
    if (ruledOut) facts.append(make("span", { className: "demo-focal-ruled" }, ruledOut.textContent.trim().replace(/\s+/g, " ")));
    const bar = make("div", { className: "demo-focal-bar" });
    bar.setAttribute("aria-hidden", "true");
    const now = make("span", { className: "demo-focal-now" });
    now.style.width = `${score}%`;
    bar.append(now);
    const legend = make("ol", { className: "demo-focal-steps" });
    legend.append(make("li", { className: "demo-step-now" }, `${score} now`));
    steps.forEach((step, index) => {
      const part = make("span", { className: `demo-focal-step demo-step-${index + 1}` });
      part.style.width = `${Math.max(0, Math.min(step.gain, 100 - score))}%`;
      bar.append(part);
      const item = make("li", { className: `demo-step-${index + 1}`, title: step.label });
      item.append(make("span", {}, step.label), " ", make("strong", {}, `+${step.gain}`));
      legend.append(item);
    });
    card.append(head, figure, facts, bar, legend);
    if (rerun) {
      card.append(
        make(
          "p",
          { className: "demo-focal-proof" },
          `After the fixes shipped, the rerun scored ${rerun.textContent.trim()}.`
        )
      );
    }

    const sorted = pages.map((page) => page.score).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    if (sorted.length > 1) {
      card.append(
        make(
          "p",
          { className: "demo-focal-why" },
          `The site score counts every problem on every page, so it sits below most page scores (the middle page scores ${median}).`
        )
      );
      const sections = new Map();
      for (const page of pages) {
        const name = page.path === "/" ? "Home" : `/${page.path.split("/")[1]}`;
        sections.set(name, [...(sections.get(name) || []), page]);
      }
      const bands = make("div", { className: "demo-bands" });
      const bandsHead = make("div", { className: "demo-bands-head" });
      const key = make("p", { className: "demo-band-key" });
      key.append(make("span", {}, "Each square is a page"));
      for (const [tone, text] of [
        ["warning", "Below 90"],
        ["notice", "90 to 94"],
        ["fine", "95 and up"]
      ]) {
        const entry = make("span");
        const swatch = make("i");
        swatch.dataset.tone = tone;
        swatch.setAttribute("aria-hidden", "true");
        entry.append(swatch, text);
        key.append(entry);
      }
      bandsHead.append(make("h3", {}, "Page scores by section"), key);
      const list = make("ul", { className: "demo-band-list" });
      const ordered = [...sections].sort(
        ([, a], [, b]) => Math.min(...a.map((page) => page.score)) - Math.min(...b.map((page) => page.score)) || b.length - a.length
      );
      for (const [name, items] of ordered.slice(0, DEMO_SECTIONS)) {
        const row = make("li");
        const squares = make("span", { className: "demo-band" });
        squares.setAttribute("role", "img");
        squares.setAttribute(
          "aria-label",
          `${name}: ${items.length} ${items.length === 1 ? "page" : "pages"}, lowest page score ${Math.min(...items.map((page) => page.score))}`
        );
        for (const page of items) {
          const square = make("i");
          square.dataset.tone = demoTone(page.score);
          square.title = `${page.path} · ${page.score}`;
          squares.append(square);
        }
        row.append(
          make("span", { className: "demo-band-name" }, name),
          squares,
          make("span", { className: "demo-band-meta" }, `${items.length} ${items.length === 1 ? "page" : "pages"}`)
        );
        list.append(row);
      }
      bands.append(bandsHead, list);
      if (ordered.length > DEMO_SECTIONS) {
        bands.append(
          make(
            "a",
            { className: "demo-band-all", href: "#pages" },
            `All ${pages.length} pages in ${ordered.length} sections`
          )
        );
      }
      card.append(bands);
    }
    intro.after(card);

    const fold = make("details", { className: "demo-score-fold" });
    const summary = make("summary", {}, "How the score adds up");
    scoreBox.querySelector(":scope > h3")?.remove();
    fold.append(summary, ...[...scoreBox.childNodes].filter((node) => !node.classList?.contains("demo-score-head")));
    scoreBox.append(fold);
    scoreBox.classList.add("demo-score-folded");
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

  const helpArticle = async () => {
    const article = document.querySelector("main > article.help-article");
    if (!article || document.querySelector(".side-layout")) return;
    const nodes = [article];
    let next = article.nextElementSibling;
    while (next && next.matches("section.band")) {
      nodes.push(next);
      next = next.nextElementSibling;
    }
    const aside = make("nav", { className: "side-nav side-help", ariaLabel: "Help center" });
    aside.append(make("a", { className: "side-title side-home", href: "/docs" }, "Help center"));
    sideLayout(aside, nodes);
    let html;
    try {
      html = await (await fetch("/docs", { credentials: "same-origin" })).text();
    } catch {
      return;
    }
    const index = new DOMParser().parseFromString(html, "text/html");
    for (const group of index.querySelectorAll("main section.help-category")) {
      const details = make("details");
      const summary = make("summary", {}, group.querySelector("h2")?.textContent.trim() || "");
      const list = make("ul");
      for (const card of group.querySelectorAll(".help-cards > li > a")) {
        const link = make("a", { href: new URL(card.getAttribute("href"), location.origin).pathname }, card.textContent.trim());
        if (link.getAttribute("href") === location.pathname) {
          link.setAttribute("aria-current", "page");
          details.open = true;
        }
        const item = make("li");
        item.append(link);
        list.append(item);
      }
      details.append(summary, list);
      aside.append(details);
    }
  };
  const roundFour = () => {
    const path = location.pathname;
    const heroEyebrow = document.querySelector("main > section.hero > .eyebrow");
    const crumb = document.querySelector("main :is(.issue-crumb, .help-crumb)");
    if (heroEyebrow && crumb && !crumb.closest(".hero")) {
      crumb.classList.add("eyebrow", "hero-crumb");
      heroEyebrow.replaceWith(crumb);
    }
    const previews = document.querySelector("main .brand-previews");
    if (previews) {
      const list = previews.closest("section")?.querySelector("ul.check-list");
      if (list && [...list.querySelectorAll("a")].every((link) => previews.querySelector(`a[href="${link.getAttribute("href")}"]`))) list.hidden = true;
    }
    for (const column of document.querySelectorAll("main .roadmap-column")) {
      const items = [...column.querySelectorAll(".roadmap-item")];
      if (items.length <= 4 || column.querySelector(".roadmap-more")) continue;
      for (const item of items.slice(4)) item.hidden = true;
      const more = make("button", { type: "button", className: "roadmap-more" }, `Show all ${items.length}`);
      more.addEventListener("click", () => {
        for (const item of items) item.hidden = false;
        more.remove();
        items[4].querySelector("a")?.focus();
      });
      column.append(more);
    }
    for (const para of document.querySelectorAll("main p")) {
      if (para.querySelectorAll("a").length >= 3 && (para.textContent.match(/ · /g) || []).length >= 2) para.classList.add("dot-links");
    }
    const plans = document.querySelector("main .plans");
    if (plans && !plans.querySelector(".btn-primary")) {
      const featured = plans.querySelector(".plan:has(.plan-badge) .btn") || plans.querySelector(".plan .btn");
      featured?.classList.replace("btn-secondary", "btn-primary");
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
    if (/^\/blog\/[^/]+$/.test(path)) {
      const last = [...document.querySelectorAll("main > section.band")].pop();
      const back = last?.querySelector('a[href$="/blog"]');
      if (last && back && !last.querySelector("h2")) {
        const link = make("a", { href: back.getAttribute("href"), className: "link-arrow" }, "All guides ");
        link.append(make("span", { className: "arrow", ariaHidden: "true" }, "→"));
        const para = make("p", { className: "post-back" });
        para.append(link);
        last.replaceChildren(para);
        last.classList.add("post-end");
      }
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
    const csvTable = main.querySelector(".csv-table");
    if (csvTable && !csvTable.dataset.trimmed) {
      csvTable.dataset.trimmed = "1";
      const rows = [...csvTable.rows];
      const head = rows[0];
      const blank = [...head.cells].map((cell, index) => rows.slice(1).every((row) => !row.cells[index]?.textContent.trim()));
      const names = [...head.cells].filter((cell, index) => blank[index]).map((cell) => cell.textContent.trim());
      if (names.length && names.length < head.cells.length) {
        for (const row of rows) [...row.cells].forEach((cell, index) => blank[index] && cell.remove());
        const note = main.querySelector(".csv-note") || make("p", { className: "csv-note" });
        if (!note.isConnected) csvTable.closest(".csv-wrap")?.after(note);
        note.textContent = `${note.textContent ? `${note.textContent} ` : ""}Blank columns to fill in: ${names.join(", ")}.`;
      }
    }
  };

  const copyButton = (getText, label) => {
    const button = make("button", { type: "button", className: "code-copy" }, "Copy");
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

  const eventGrid = () => {
    const heading = [...document.querySelectorAll("main h2")].find((h2) => h2.textContent.trim() === "Events");
    if (!heading || heading.nextElementSibling?.classList.contains("event-grid")) return;
    const paras = [];
    for (let node = heading.nextElementSibling; node && node.tagName === "P"; node = node.nextElementSibling) paras.push(node);
    const names = [];
    let prefix = "";
    for (const code of paras.flatMap((para) => [...para.querySelectorAll("code")])) {
      const text = code.textContent.trim();
      if (/^[a-z_]+\.[a-z_.]+$/.test(text)) {
        prefix = text.split(".")[0];
        names.push(text);
      } else if (/^\.[a-z_]+$/.test(text) && prefix) names.push(`${prefix}${text}`);
    }
    const unique = [...new Set(names)];
    if (unique.length < 8) return;
    const grid = make("ul", { className: "event-grid" });
    grid.setAttribute("aria-label", `${unique.length} event names`);
    for (const name of unique) {
      const item = make("li");
      item.append(make("code", {}, name));
      grid.append(item);
    }
    heading.after(grid);
    const details = make("details", { className: "fold event-notes" });
    details.append(make("summary", {}, "What each event means"));
    grid.after(details);
    details.append(...paras);
  };

  const roundSix = () => {
    const path = location.pathname.replace(/\/$/, "");
    for (const pre of document.querySelectorAll("main pre:is(.help-code, .api-code)")) {
      if (pre.parentElement.classList.contains("code-wrap")) continue;
      const wrap = make("div", { className: "code-wrap" });
      pre.before(wrap);
      wrap.append(pre, copyButton(() => pre.textContent, `Copy ${pre.getAttribute("aria-label") || "code"}`));
    }
    if (path === "/docs/webhooks") eventGrid();
    for (const para of document.querySelectorAll("main p.dot-links")) {
      const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode())
        if (node.parentElement === para && / · /.test(node.data)) node.data = node.data.replace(/ · /g, "\u00a0· ");
    }
    if (/^\/blog\/[^/]+$/.test(path) && path !== "/blog/feed.xml") document.querySelector("main")?.classList.add("nl-article");
    if (["/support", "/privacy", "/terms", "/dpa", "/security", "/accessibility"].includes(path)) {
      const main = document.querySelector("main");
      main?.classList.add("nl-prose");
      const updated = [...document.querySelectorAll("main p")].find((para) => /^Last updated:/.test(para.textContent.trim()));
      const title = document.querySelector("main h1");
      if (updated && title && !updated.classList.contains("byline")) {
        updated.classList.add("byline");
        title.after(updated);
      }
    }
  };

  const roundEight = () => {
    const path = location.pathname.replace(/\/$/, "");
    const heroPages = ["/small-business-seo-audit", "/rendered-vs-static-seo-audit", "/ai-answer-readiness", "/shopify-seo-audit", "/agencies", "/integrations", "/proof"];
    const hero = document.querySelector("main > section:first-of-type");
    const actions = document.querySelector("main .site-cta-actions");
    if ((heroPages.includes(path) || /^\/integrations\/[^/]+$/.test(path)) && hero && actions && !hero.querySelector(".hero-actions")) {
      const copy = actions.cloneNode(true);
      copy.className = "hero-actions";
      copy.querySelectorAll(".btn-lg").forEach((button) => button.classList.remove("btn-lg"));
      const lead = [...hero.children].filter((node) => node.matches("p:not(.eyebrow, .kicker)")).pop();
      (lead || hero.querySelector("h1"))?.after(copy);
    }
    for (const cell of document.querySelectorAll("[aria-label='False alarms ruled out'] td")) {
      if (cell.querySelector("wbr")) continue;
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      const texts = [];
      for (let node = walker.nextNode(); node; node = walker.nextNode()) texts.push(node);
      for (const text of texts) {
        const parts = text.data.split(/(?<=[/.\-_])(?=\S)/);
        if (parts.length > 1) text.replaceWith(...parts.flatMap((part, index) => (index ? [document.createElement("wbr"), part] : [part])));
      }
    }
    if (["/support", "/privacy", "/terms", "/dpa", "/security", "/accessibility"].includes(path)) {
      const title = document.querySelector("main h1");
      if (title && !title.previousElementSibling?.matches(".eyebrow, .kicker")) title.before(make("p", { className: "eyebrow" }, { "/support": "Support", "/security": "Trust", "/accessibility": "Trust" }[path] || "Legal"));
    }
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
    checkNote();
    methodologyGroups();
    linkRows();
    roundThree();
    roundFour();
    if (location.pathname === "/docs/api") apiPage();
    if (/^\/docs\/[^/]+$/.test(location.pathname)) helpArticle();
    const page = {
      "/small-business-seo-audit": smallBusiness,
      "/rendered-vs-static-seo-audit": renderedVsStatic,
      "/ai-answer-readiness": aiReadiness,
      "/shopify-seo-audit": shopify,
      "/agencies": agencies,
      "/about": about,
      "/status": statusPage,
      "/privacy": legalPage,
      "/terms": legalPage,
      "/dpa": legalPage,
      "/support": supportPage,
      "/tools": toolsPage,
      "/integrations": integrationsPage,
      "/vs": comparePage,
      "/changelog": changelogPage,
      "/blog": blogPage,
      "/demo": demoPage
    }[location.pathname.replace(/\/$/, "")];
    if (page) page();
    if (/^\/vs\/[^/]+\/?$/.test(location.pathname)) vsDetailPage();
    if (/^\/integrations\/[^/]+\/?$/.test(location.pathname)) {
      const more = [...document.querySelectorAll("main .growth-section")]
        .find((section) => /^More /.test(section.querySelector("h2")?.textContent || ""))
        ?.querySelector(".growth-grid");
      if (more?.querySelector("a.card")) rowsFromCards(more, true);
    }
    roundFive();
    roundSix();
    roundEight();
    if (/^\/(support|roadmap|docs)(\/|$)/.test(location.pathname)) document.body.dataset.chatPhone = "";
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
