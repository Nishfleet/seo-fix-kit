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
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run, { once: true });
  else run();
})();
