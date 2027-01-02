/** @typedef {import("./columns.js").Table & { field: string }} PickerTable */
/** @typedef {(field: string, choice: import("./columns.js").Choice) => void} Choose */

/** @param {string} tag @param {Record<string, string>} [attributes] @param {string} [text] */
function make(tag, attributes = {}, text = "") {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  element.textContent = text;
  return element;
}

/** @param {PickerTable} table @param {string} title @param {Choose} choose */
function build(table, title, choose) {
  const id = `columns-${table.field}`;
  const set = make("fieldset", { class: "column-picker", id, "data-picker": table.field });
  const grid = make("div", { class: "column-picker-grid" });
  const heading = /** @type {HTMLInputElement} */ (make("input", { type: "checkbox" }));
  const selects = table.roles.map((role, i) => {
    const select = /** @type {HTMLSelectElement} */ (
      make("select", { class: "field", id: `${id}-${i}`, "aria-describedby": `${id}-${i}-sample` })
    );
    select.append(make("option", { value: "-1" }, role.optional ? "Not used" : "Choose a column"));
    table.names.forEach((_, column) => select.append(make("option", { value: String(column) })));
    const wrapper = make("div", { class: "tool-field" });
    wrapper.append(
      make("label", { for: select.id }, role.optional ? `${role.label} (optional)` : role.label),
      select,
      make("span", { class: "tool-help", id: `${id}-${i}-sample` })
    );
    grid.append(wrapper);
    return select;
  });
  const state = make("p", { class: "tool-help column-picker-state", id: `${id}-state` });
  heading.setAttribute("aria-describedby", state.id);
  const tick = make("label", { class: "column-picker-heading" });
  tick.append(heading, make("span", {}, "First row is a heading"));
  set.append(
    make("legend", {}, `Match your columns: ${title}`),
    make("p", { class: "tool-help" }, `Your paste has ${table.names.length} columns. Say which one is which.`),
    grid,
    tick,
    state
  );
  set.addEventListener("change", () =>
    choose(table.field, {
      sig: String(set.dataset.sig),
      heading: heading.checked,
      picks: selects.map((select) => Number(select.value))
    })
  );
  return set;
}

/** @param {HTMLElement} set @param {PickerTable} table */
function fill(set, table) {
  set.dataset.sig = table.sig;
  /** @type {HTMLInputElement} */ (set.querySelector("input")).checked = table.heading;
  /** @type {Element} */ (set.querySelector(".column-picker-state")).textContent = table.heading
    ? `Row 1 (${table.first}) is read as a heading and left out of the result.`
    : `Row 1 (${table.first}) is read as data and goes into the result. Tick the box above if it is a heading.`;
  set.querySelectorAll("select").forEach((select, i) => {
    table.names.forEach((name, column) => {
      select.options[column + 1].textContent = name;
    });
    const pick = table.picks[i] ?? -1;
    select.value = String(pick);
    const sample = table.samples[pick];
    /** @type {Element} */ (select.nextElementSibling).textContent = sample ? `First value: ${sample}` : "";
  });
}

/** @param {HTMLElement} box @param {PickerTable[]} tables */
function pointDown(box, tables) {
  const form = /** @type {Element} */ (box.closest("[data-tool]"));
  const wanted = tables
    .filter((table) => table.roles.some(({ optional }, i) => !optional && !(table.picks[i] >= 0)))
    .map((table) => `#columns-${table.field}`);
  const links = [...form.querySelectorAll(".column-picker-jump")];
  for (const link of links) if (!wanted.includes(String(link.getAttribute("href")))) link.remove();
  for (const href of wanted)
    if (!links.some((link) => link.getAttribute("href") === href))
      form
        .querySelector(`#tool-${href.slice("#columns-".length)}`)
        ?.parentElement?.append(make("a", { class: "column-picker-jump", href }, "Choose your columns below"));
}

/** @param {HTMLElement} box @param {PickerTable[]} tables @param {HTMLFormElement} form @param {Choose} choose */
export function showColumnPickers(box, tables, form, choose) {
  const shown = [...box.querySelectorAll("fieldset")];
  for (const set of shown)
    if (!tables.some((table) => table.field === set.dataset.picker && table.names.length === Number(set.dataset.count)))
      set.remove();
  for (const table of tables) {
    let set = /** @type {HTMLElement | null} */ (box.querySelector(`[data-picker="${table.field}"]`));
    if (!set) {
      const title = form.querySelector(`label[for="tool-${table.field}"]`)?.textContent || table.field;
      set = build(table, title, choose);
      set.dataset.count = String(table.names.length);
      box.append(set);
    }
    fill(set, table);
  }
  pointDown(box, tables);
}
