import { SERP_LIMITS, estimateTextWidth, truncateToWidth } from "./generators.js";
import { isFieldVisible } from "./catalog.js";
import { clip } from "./columns.js";

/** @typedef {{ label?: unknown, value?: unknown, plain?: boolean }} Detail */
/** @typedef {{ label?: unknown, value?: unknown, tone?: string, wide?: boolean }} StatRow */
/** @typedef {Record<string, unknown>} TableRow */
/** @typedef {{ key: string, label: string }} Column */
/** @typedef {{ level: "fail" | "error" | "warn" | "info", text?: unknown, href?: string, retry?: boolean, field?: string }} Note */
/** @typedef {{ kind: string, title?: string, description?: string, url?: string, image?: string, large?: boolean,
 *   badImage?: boolean, measurements?: Detail[], ok?: boolean, headline?: string, details?: Detail[], rows?: StatRow[],
 *   summary?: string | null, tables?: { title?: string, rows: TableRow[] }[] }} Preview */
/** @typedef {import("./catalog.js").ToolField} Field */
/** @typedef {{ slug: string, title: string, description: string, live?: unknown, fields: Field[] }} Tool */
/** @typedef {{ empty?: boolean, unusable?: boolean, notes: Note[], code?: string, filename?: string, language?: string,
 *   countsTips?: boolean, checked?: boolean, unreached?: boolean, pending?: boolean, preview?: Preview | null }} ToolResult */
/** @typedef {import("./generators.js").TextMeasure} Measure */

/** @param {unknown} value */
export function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** @param {Field} field @param {unknown} value @param {string} id */
function fieldControl(field, value, id) {
  const about = [
    field.help ? field.label : `The ${String(field.label).toLowerCase()} to use`,
    field.help,
    field.placeholder ? `like ${field.placeholder}` : ""
  ]
    .filter(Boolean)
    .join(". ");
  const common = `id="${id}" name="${esc(field.name)}" toolparamdescription="${esc(about)}"${field.placeholder ? ` placeholder="${esc(field.placeholder)}"` : ""}${field.help ? ` aria-describedby="${id}-help"` : ""}`;
  if (field.type === "textarea") {
    const prose = /^(de|summary|text|faq)/.test(field.name) ? " is-prose" : "";
    const lines = field.lines ? " is-lines" : "";
    return `<textarea class="field tool-textarea${prose}${lines}"${lines ? ' wrap="off"' : ""} ${common} rows="${field.rows ?? 5}"${prose ? ` style="--rows:${field.rows ?? 5}"` : ""} spellcheck="false">${esc(value)}</textarea>`;
  }
  if (field.type === "select") {
    const options = /** @type {NonNullable<Field["options"]>} */ (field.options)
      .map(
        (option) =>
          `<option value="${esc(option.value)}"${option.value === value ? " selected" : ""}>${esc(option.label)}</option>`
      )
      .join("");
    return `<select class="field" ${common}>${options}</select>`;
  }
  const type =
    field.type === "url" ? "url" : field.type === "date" || field.type === "datetime-local" ? field.type : "text";
  const extra = field.type === "url" ? ' inputmode="url" autocomplete="off" spellcheck="false"' : ' autocomplete="off"';
  return `<input class="field" type="${type}" ${common} value="${esc(value)}"${extra} />`;
}

/** @param {Tool} tool */
export function webmcpFormAttributes(tool) {
  const name = tool.slug.replace(/[^a-z0-9]+/gi, "_");
  const field = tool.fields.find((item) =>
    tool.live ? item.name === "url" : item.placeholder && !/^https?:\/\/$/.test(item.placeholder)
  );
  const sample = tool.live ? "https://example.com/page" : field?.placeholder;
  const description = `${tool.description} Use it when someone asks for ${tool.title.toLowerCase()} and doesn’t need an account. Returns the result on the page; nothing is saved or sent anywhere${tool.live ? " except the public URL it checks" : ""}. Example: ${field && sample ? `fill in ${field.label} with ${sample}` : "start from the built-in example"}.`;
  return `toolname="${esc(name)}" tooldescription="${esc(description)}"`;
}

/** @param {Tool} tool @param {Record<string, unknown>} values */
export function renderFields(tool, values) {
  return tool.fields
    .map((field) => {
      const id = `tool-${field.name}`;
      const hidden = isFieldVisible(field, values) ? "" : " hidden";
      const wide = field.wide || field.type === "textarea" ? " tool-field-wide" : "";
      const help = field.help ? `<span class="tool-help" id="${id}-help">${esc(field.help)}</span>` : "";
      return `<div class="tool-field${wide}" data-field="${esc(field.name)}"${hidden}>
          <label for="${id}">${esc(field.label)}</label>
          ${fieldControl(field, values[field.name] ?? "", id)}
          ${help}${tool.live || field.refusable ? `<p class="tool-field-error" id="${id}-error"${tool.live ? ' role="alert"' : ""} hidden></p>` : ""}
        </div>`;
    })
    .join("\n        ");
}

/** @param {string | undefined} url */
function hostAndPath(url) {
  try {
    const parsed = new URL(/** @type {string} */ (url));
    const crumbs = parsed.pathname.split("/").filter(Boolean);
    return { host: parsed.hostname.replace(/^www\./, ""), crumbs };
  } catch {
    return { host: "example.com", crumbs: [] };
  }
}

/** @param {Preview} preview
 * @param {{ measure: Measure, descriptionPx: number, variant: "desktop" | "mobile" }} options */
function serpCard(preview, { measure, descriptionPx, variant }) {
  const title = truncateToWidth(preview.title || "Untitled page", SERP_LIMITS.titlePx, SERP_LIMITS.titleFont, measure);
  const description = truncateToWidth(preview.description || "", descriptionPx, SERP_LIMITS.descriptionFont, measure);
  const { host, crumbs } = hostAndPath(preview.url);
  const trail = [host, ...crumbs].map(esc).join(" › ");
  return `<figure class="serp serp-${variant}">
            <figcaption>${variant === "mobile" ? "Mobile" : "Desktop"}</figcaption>
            <div class="serp-site"><span class="serp-favicon" aria-hidden="true">${esc(host.charAt(0).toUpperCase())}</span><span><strong>${esc(host)}</strong><small>${trail}</small></span></div>
            <p class="serp-title">${esc(title.text)}</p>
            <p class="serp-description">${esc(description.text)}</p>
          </figure>`;
}

/** @param {Preview} preview */
function socialCard(preview) {
  const { host } = hostAndPath(preview.url);
  const image = preview.image
    ? `<div class="og-image" data-src="${esc(preview.image)}"><span>${esc(preview.large ? "1200 × 630 image" : "Square image")}</span></div>`
    : `<div class="og-image og-image-missing"><span>${preview.badImage ? "Image URL isn’t a web address" : "No image set"}</span></div>`;
  return `<figure class="og-card${preview.large ? "" : " og-card-small"}">
            ${image}
            <figcaption>
              <small>${esc(host.toUpperCase())}</small>
              <strong>${esc(preview.title || "Untitled page")}</strong>
              <span>${esc(preview.description || "")}</span>
            </figcaption>
          </figure>`;
}

/** @param {TableRow[]} rows @param {Column[]} columns */
function rowsTable(rows, columns) {
  if (!rows.length) return `<p class="tool-empty">Nothing repeats yet.</p>`;
  return `<table class="tool-table">
            <thead><tr>${columns.map((c) => `<th scope="col">${esc(c.label)}</th>`).join("")}</tr></thead>
            <tbody>${rows.map((row) => `<tr>${columns.map((c, i) => (i === 0 ? `<th scope="row">${esc(row[c.key])}</th>` : `<td>${esc(row[c.key])}</td>`)).join("")}</tr>`).join("")}</tbody>
          </table>`;
}

/** @param {Preview | null | undefined} preview @param {Measure} measure */
function renderPreview(preview, measure) {
  if (!preview) return "";
  switch (preview.kind) {
    case "serp": {
      const measurements = preview.measurements
        ? `<dl class="tool-measure">${preview.measurements.map((m) => `<div><dt>${esc(m.label)}</dt><dd>${esc(m.value)}</dd></div>`).join("")}</dl>`
        : "";
      return `<div class="tool-preview serp-pair">
          ${serpCard(preview, { measure, descriptionPx: SERP_LIMITS.descriptionPxDesktop, variant: "desktop" })}
          ${serpCard(preview, { measure, descriptionPx: SERP_LIMITS.descriptionPxMobile, variant: "mobile" })}
        </div>${measurements}`;
    }
    case "social":
      return `<div class="tool-preview">${socialCard(preview)}</div>`;
    case "verdict":
      return `<div class="tool-preview verdict ${preview.ok ? "verdict-ok" : "verdict-blocked"}" role="status">
          <p class="verdict-headline"><span aria-hidden="true">${preview.ok ? "✓" : "✕"}</span> ${esc(preview.headline)}</p>
          <dl class="tool-measure">${/** @type {Detail[]} */ (preview.details).map((d) => `<div><dt>${esc(d.label)}</dt><dd>${d.plain ? esc(d.value) : `<code>${breakable(d.value)}</code>`}</dd></div>`).join("")}</dl>
        </div>`;
    case "stats":
      return `<dl class="tool-stats">${/** @type {StatRow[]} */ (preview.rows).map(statTile).join("")}</dl>`;
    case "tables":
      return `${preview.summary ? `<p class="tool-summary">${esc(preview.summary)}</p>` : ""}
        <div class="tool-tables">${
          /** @type {NonNullable<Preview["tables"]>} */ (preview.tables)
            .map(
              (table) =>
                `<section><h3>${esc(table.title)}</h3>${rowsTable(table.rows, [
                  { key: "phrase", label: "Phrase" },
                  { key: "count", label: "Times" },
                  { key: "density", label: "Share" }
                ])}</section>`
            )
            .join("")
        }</div>`;
    default:
      return "";
  }
}

const NOTE_LABELS = { fail: "Didn’t run", error: "Fix", warn: "Check", info: "Tip" };

/** @param {unknown} text */
function breakable(text) {
  return esc(text).replace(/(\/+|\.|\?|&amp;|=)/g, "$1<wbr>");
}

/** @param {unknown} text */
function clipQuotes(text) {
  return String(text)
    .split(/(“[^”]*”|(?<=URL: ).{81,}|\S{80,}[^\s.])/)
    .map((part, i) => {
      const quoted = part[0] === "“";
      const full = quoted ? part.slice(1, -1) : part;
      const shown = clip(full);
      if (!(i % 2) || shown === full) return esc(part);
      const span = `<span class="note-clip" title="${esc(full)}">${esc(shown)}</span>`;
      return quoted ? `“${span}”` : span;
    })
    .join("");
}

/** @param {StatRow} row */
function statTile(row) {
  const value = String(row.value ?? "");
  const classes = [row.tone && `stat-${row.tone}`, row.wide && "stat-text"].filter(Boolean).join(" ");
  const title = value.length > 24 ? ` title="${esc(value)}"` : "";
  return `<div${classes ? ` class="${esc(classes)}"` : ""}><dt>${esc(row.label)}</dt><dd${title}>${esc(value)}</dd></div>`;
}

/** @param {Note} note */
function noteBody(note) {
  const text = note.href ? `<a href="${note.href}">${clipQuotes(note.text)}</a>` : clipQuotes(note.text);
  const retry =
    note.level !== "fail" || note.retry === false
      ? ""
      : `<button class="btn btn-secondary btn-sm" type="button" data-tool-retry>Try again</button>`;
  return `<span class="note-text">${text}</span>${retry}`;
}

/** @param {Note[]} notes @param {boolean} empty */
function renderNotes(notes, empty) {
  if (!notes.length) return empty ? "" : `<p class="tool-ok"><span aria-hidden="true">✓</span> No problems found.</p>`;
  const order = { fail: -1, error: 0, warn: 1, info: 2 };
  return `<ul class="tool-notes">${[...notes]
    .sort((a, b) => order[a.level] - order[b.level])
    .map(
      (note) =>
        `<li class="note-${note.level}"><span class="note-tag">${NOTE_LABELS[note.level]}</span>${noteBody(note)}</li>`
    )
    .join("")}</ul>`;
}

/** @param {ToolResult} result
 * @param {{ measure?: Measure, countTips?: boolean }} [options] */
export function renderOutput(result, { measure = estimateTextWidth, countTips = false } = {}) {
  const empty = Boolean(result.empty);
  const off = empty || result.unusable ? " disabled" : "";
  const errors = result.notes.filter((note) => note.level === "error").length;
  const code = result.code
    ? `<div class="tool-code">
          <div class="tool-code-bar">
            <span>${esc(result.filename || "Result")}</span>
            <span class="tool-code-actions">
              <button class="btn btn-secondary btn-sm" type="button" data-copy${off}>Copy</button>
              ${result.filename ? `<button class="btn btn-ghost btn-sm" type="button" data-download="${esc(result.filename)}"${off}>Download</button>` : ""}
            </span>
          </div>
          <pre class="code-block" data-code data-language="${esc(result.language)}" tabindex="0" aria-label="Generated code">${esc(result.code)}</pre>
        </div>`
    : "";
  const warnings = result.notes.filter((note) => note.level === "warn").length;
  const tips = countTips && result.countsTips ? result.notes.length - errors - warnings : 0;
  const waiting = result.checked === false;
  const failedRun = result.notes.some((note) => note.level === "fail");
  const status = result.unreached
    ? "Couldn’t check that address"
    : failedRun
      ? "The check didn’t run"
      : errors
        ? `${errors} thing${errors === 1 ? "" : "s"} to fix`
        : result.pending
          ? "Choose your columns"
          : empty
            ? "Waiting for input"
            : warnings
              ? `${warnings} thing${warnings === 1 ? "" : "s"} to check`
              : waiting
                ? "Ready to check"
                : tips
                  ? `${tips} tip${tips === 1 ? "" : "s"}`
                  : result.checked
                    ? "Checked"
                    : "Ready to use";
  const notes = renderNotes(result.notes, empty);
  const lead = errors || (!empty && (failedRun || warnings));
  const preview = empty && result.preview?.kind === "verdict" ? null : result.preview;
  return `<p class="tool-status${failedRun || result.unreached ? " is-failed" : errors ? " has-errors" : empty || waiting || result.pending ? " is-waiting" : ""}">${esc(status)}</p>
        ${lead ? notes : ""}
        ${renderPreview(preview, measure)}
        ${code}
        ${lead ? "" : notes}`;
}

/** @param {{ id: string, title: string,
 *   items: { id: string, text: string, auto?: unknown, tool?: string }[] }[]} checklist */
export function renderChecklist(checklist) {
  const total = checklist.reduce((sum, group) => sum + group.items.length, 0);
  const groups = checklist
    .map(
      (group) => `<fieldset class="checklist-group" data-group="${esc(group.id)}">
          <legend>${esc(group.title)} <span data-group-count>0/${group.items.length}</span></legend>
          ${group.items
            .map(
              (item) => `<label class="checklist-item">
              <input type="checkbox" name="${esc(group.id)}.${esc(item.id)}" />
              <span><span>${esc(item.text)}</span>${item.auto ? ' <em class="auto-tag">Checked for you</em>' : ""}${
                item.tool ? ` <a href="/tools/${esc(item.tool)}">Open tool</a>` : ""
              }</span>
            </label>`
            )
            .join("")}
        </fieldset>`
    )
    .join("");
  return `<div class="checklist" data-checklist>
        <noscript><p class="tool-help no-script-note">Without JavaScript the boxes tick, but they are not counted or saved. Turn JavaScript on to keep your progress.</p></noscript>
        <div class="checklist-progress">
          <p><strong data-done>0</strong> of ${total} done</p>
          <div class="checklist-bar" role="progressbar" aria-label="Checklist progress" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="0"><span data-bar></span></div>
          <button class="btn btn-ghost btn-sm" type="button" data-reset-checklist>Clear ticks</button>
          <p role="alert" hidden>The checklist could not load. Reload the page to try again.</p>
        </div>
        ${groups}
      </div>`;
}
