import { copyAndAnnounce } from "../copy-text.js";
import { exampleValues, isFieldVisible, toolBySlug } from "./catalog.js";
import { SERP_LIMITS, estimateTextWidth, info } from "./generators.js";
import { renderOutput } from "./render.js";
import { unquote } from "./columns.js";
import { loadChecks, loadRedirects } from "./live-lazy.js";
import { deadline } from "../deadline.js";
import { publicUrlError } from "../public-check/url.js";

export const LIVE_CHECK_WAIT_MS = 60_000;
const UNREACHED = "We could not reach SEO Fix Kit. Check your connection and try again.";
const LIVE_CHECK_TOO_SLOW = `That site took longer than ${LIVE_CHECK_WAIT_MS / 1000} seconds to check, so we stopped waiting. Try again, or check that it loads in a browser.`;

const extras = () => import("./extras.js");

function canvasMeasure() {
  try {
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return estimateTextWidth;
    return (text, font = SERP_LIMITS.titleFont) => {
      context.font = font;
      return Math.round(context.measureText(String(text)).width);
    };
  } catch {
    return estimateTextWidth;
  }
}

function readValues(form, tool) {
  const values = {};
  for (const field of tool.fields) {
    const control = form.elements.namedItem(field.name);
    if (!control) continue;
    values[field.name] =
      control.type === "checkbox" ? control.checked : field.type === "url" ? unquote(control.value) : control.value;
  }
  return values;
}

function loadImages(root) {
  for (const holder of root.querySelectorAll(".og-image[data-src]")) {
    const image = new Image();
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("load", () => {
      holder.replaceChildren(image);
      holder.classList.add("has-image");
    });
    image.addEventListener("error", () => holder.classList.add("og-image-missing"));
    image.src = holder.dataset.src;
  }
}

function copyBySelection(text) {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  return ok;
}

function flash(button, label, live) {
  const original = button.dataset.label || button.textContent;
  button.dataset.label = original;
  button.textContent = label;
  if (live) live.textContent = label;
  clearTimeout(Number(button.dataset.timer));
  button.dataset.timer = String(setTimeout(() => (button.textContent = original), 1600));
}

function wireTool(root, tool) {
  const form = root.querySelector("[data-tool-form]");
  const output = root.querySelector("[data-tool-output]");
  const live = root.querySelector("[data-tool-live]");
  const waitingHtml = output.innerHTML;
  const measure = canvasMeasure();
  const newLook = document.documentElement.dataset.look === "new";
  let timer = 0;
  let lastCode = output.querySelector("[data-code]")?.textContent || "";
  let lastFilename = output.querySelector("[data-download]")?.dataset.download || "";
  let lastHtml = "";
  let edited = false;

  let liveData = null;
  let liveFor = "";
  let busy = false;

  let choices = {};
  let tables = [];
  const columns = document.createElement("div");
  columns.className = "tool-columns";
  output.before(columns);
  const choose = (field, choice) => {
    edited = true;
    choices[field] = choice;
    update();
  };
  const showColumns = () => {
    if (!tables.length && !columns.firstChild) return;
    import("./column-picker.js").then(
      (picker) => picker.showColumnPickers(columns, tables, form, choose),
      () => (columns.textContent = "The column choices could not load. Reload the page to try again.")
    );
  };

  const loader = tool.live ? loadChecks : tool.slug === "redirects" && loadRedirects;
  let loaded = !loader;
  let loading = null;
  let helpers;
  const load = () => {
    loading ||= loader().then(
      () => {
        loaded = true;
        update();
      },
      (error) => {
        loading = null;
        throw error;
      }
    );
    return loading;
  };
  if (loader)
    load().catch(() => {
      if (!tool.live)
        output.innerHTML = `<p class="tool-status is-failed" role="alert">This tool could not load. Reload the page.</p>`;
    });
  if (tool.live) {
    extras().then(
      (more) => (helpers = more),
      () => {}
    );
  }

  function holdSample() {
    const status = output.querySelector(".tool-status:not(.is-failed)");
    if (!edited || !status) return;
    status.textContent = "Loading…";
    status.className = "tool-status is-waiting";
    for (const button of output.querySelectorAll("[data-copy], [data-download]")) button.disabled = true;
  }

  function update() {
    if (!loaded) return tool.live ? undefined : holdSample();
    const values = readValues(form, tool);
    if (tool.live && values.url !== liveFor) liveData = null;
    for (const field of tool.fields) {
      const wrapper = form.querySelector(`[data-field="${field.name}"]`);
      if (wrapper) wrapper.hidden = !isFieldVisible(field, values);
    }
    let result = tool.generate({ ...values, columns: choices }, measure, liveData);
    const idle = tool.fields.every(({ name }) => !values[name] || form.elements.namedItem(name).tagName === "SELECT");
    if (idle && (result.unusable || !result.code) && result.notes.some((note) => note.level === "error"))
      result = { empty: true, notes: [info("Fill in the form to see your result.")] };
    tables = result.tables || [];
    showColumns();
    for (const field of tool.fields)
      if (field.refusable)
        showFieldError(field.name, result.notes.find((note) => note.field === field.name)?.text || "");
    lastCode = result.code;
    lastFilename = result.filename;
    const html = renderOutput(result, { measure, countTips: newLook });
    if (html === lastHtml && (!edited || live.textContent)) return;
    lastHtml = html;
    output.innerHTML = html;
    if (edited && result.preview?.image)
      extras().then(
        (loaded) => loaded.loadImages(output),
        () => {}
      );
    const errors = result.notes.filter((note) => note.level === "error").length;
    const failedRun = result.notes.some((note) => note.level === "fail");
    if (edited)
      live.textContent =
        tool.live && !liveData
          ? ""
          : result.unreached
            ? "Couldn’t check that address."
            : failedRun
              ? "The check didn’t run."
              : result.pending
                ? "Choose your columns, above the result."
                : errors
                  ? `Updated. ${errors} thing${errors === 1 ? "" : "s"} to fix.`
                  : "Updated.";
  }

  function showUnreached() {
    output.innerHTML = renderOutput({
      checked: false,
      notes: [{ level: "fail", text: liveData.error }]
    });
    live.textContent = "The check didn’t run.";
  }

  function showFieldError(name, text) {
    const box = form.querySelector(`#tool-${name}-error`);
    if (!box) return;
    const input = form.elements.namedItem(name);
    box.textContent = text;
    box.hidden = !text;
    for (const [name, value] of [
      ["aria-invalid", "true"],
      ["aria-describedby", box.id]
    ])
      if (text) input.setAttribute(name, value);
      else input.removeAttribute(name);
  }

  const fitHeight = (area) => {
    area.style.height = "";
    const border = area.offsetHeight - area.clientHeight;
    if (area.scrollHeight > area.clientHeight) area.style.height = `${area.scrollHeight + border}px`;
  };
  const fitAll = () => form.querySelectorAll("textarea.is-prose").forEach(fitHeight);
  form.addEventListener("input", (event) => {
    if (event.target.matches?.("textarea.is-prose")) fitHeight(event.target);
  });
  window.addEventListener("resize", fitAll);
  fitAll();

  form.addEventListener("input", () => {
    edited = true;
    clearTimeout(timer);
    timer = setTimeout(update, 90);
  });
  form.addEventListener("change", () => {
    edited = true;
    update();
  });
  const run = form.querySelector("[data-tool-run]");
  run?.addEventListener("mousedown", (event) => {
    event.preventDefault();
    clearTimeout(timer);
  });
  run?.addEventListener("click", (event) => event.detail && run.focus({ focusVisible: false }));
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const done = submitTool();
    if (event.agentInvoked && typeof event.respondWith === "function") event.respondWith(done);
  });

  async function submitTool() {
    if (!tool.live) {
      if (!loaded) await load();
      update();
      return agentResult();
    }
    const values = readValues(form, tool);
    const address = String(values.url || "").trim();
    const invalid = publicUrlError(address);
    if (invalid) {
      showFieldError("url", invalid);
      live.textContent = "";
      form.querySelector("input")?.focus();
      return invalid;
    }
    if (busy) return "A check is already running.";
    busy = true;
    const label = run.innerHTML;
    run.setAttribute("aria-disabled", "true");
    run.textContent = live.textContent = "Checking…";
    const limit = deadline(LIVE_CHECK_WAIT_MS);
    const cancel = form.querySelector("[data-tool-cancel]");
    if (cancel) {
      cancel.hidden = false;
      cancel.onclick = limit.cancel;
    }
    const status = output.querySelector(".tool-status");
    if (status) {
      status.className = "tool-status is-waiting is-running";
      status.textContent = "Checking…";
    }
    try {
      if (!loaded)
        await Promise.race([
          load(),
          new Promise((_, reject) => limit.signal.addEventListener("abort", reject, { once: true }))
        ]);
      const response = await fetch("/api/tools/live", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: values.url, tool: tool.slug }),
        signal: limit.signal
      });
      liveData = await response.json().catch(() => ({ error: "Something went wrong. Try again." }));
      if (!response.ok && !liveData?.error) liveData = { error: "The check didn’t run. Try again." };
      if (response.status > 499) liveData.server = 1;
      if (response.status === 429) liveData.limited = 1;
      if (response.status === 400) liveData.invalid = 1;
    } catch {
      liveData = { error: UNREACHED, server: 1 };
    }
    limit.clear();
    if (cancel) cancel.hidden = true;
    busy = false;
    run.removeAttribute("aria-disabled");
    run.innerHTML = label;
    if (limit.stopped() === "cancelled") {
      run.focus();
      lastHtml = "";
      if (loaded) update();
      else output.innerHTML = waitingHtml;
      live.textContent = "Check cancelled.";
      return "Check cancelled.";
    }
    if (limit.stopped()) liveData = { error: LIVE_CHECK_TOO_SLOW, server: 1 };
    liveFor = values.url;
    showFieldError("url", liveData?.invalid ? liveData.error : "");
    const held = document.activeElement;
    const inResult = output.contains(held);
    if (held === document.body) run.focus();
    edited = true;
    lastHtml = "";
    if (loaded) update();
    else showUnreached();
    if (inResult && !held.isConnected) focusResult();
    if (liveData?.invalid) form.querySelector("input")?.focus();
    else helpers?.revealResult(output, newLook);
    if (newLook) announceResult();
    if (liveData?.invalid) live.textContent = "";
    return agentResult();
  }

  function focusResult() {
    const next = output.querySelector("[data-tool-retry]") || output.querySelector(".tool-status");
    if (!next) return;
    if (!next.matches("button")) next.tabIndex = -1;
    next.focus({ preventScroll: true });
  }

  function announceResult() {
    const status = output.querySelector(".tool-status")?.textContent.trim();
    if (status) live.textContent = `${status}.`;
  }

  function agentResult() {
    if (liveData?.error) return liveData.error;
    const notes = output.textContent.replace(/\s+/g, " ").trim().slice(0, 4000);
    return lastCode ? `${notes}\n\n${lastFilename || "Output"}:\n${lastCode}` : notes;
  }

  root.querySelector("[data-tool-clear]")?.addEventListener("click", () => {
    for (const field of tool.fields) {
      const control = form.elements.namedItem(field.name);
      if (control && control.tagName !== "SELECT") control.value = "";
    }
    choices = {};
    fitAll();
    clearTimeout(timer);
    update();
    if (tool.live) showFieldError("url", "");
    live.textContent = "Cleared.";
    form.querySelector("input, textarea")?.focus();
  });
  root.querySelector("[data-tool-example]")?.addEventListener("click", () => {
    if (busy) return;
    const values = exampleValues(tool, readValues(form, tool));
    choices = {};
    for (const field of tool.fields) {
      const control = form.elements.namedItem(field.name);
      if (control) control.value = values[field.name] || control.defaultValue || "";
    }
    fitAll();
    if (tool.live) {
      submitTool();
      return;
    }
    update();
  });

  output.addEventListener("click", async (event) => {
    if (event.target.closest("[data-tool-retry]")) {
      form.querySelector("[data-tool-run]")?.click();
      return;
    }
    const copy = event.target.closest("[data-copy]");
    if (copy) {
      const copied = await copyAndAnnounce(lastCode, copyBySelection);
      copy.focus();
      flash(copy, copied ? "Copied" : "Couldn't copy");
      return;
    }
    const download = event.target.closest("[data-download]");
    if (download) {
      extras().then(
        (loaded) => {
          loaded.saveFile(lastCode, lastFilename);
          flash(download, "Downloaded", live);
        },
        () => flash(download, "Try again", live)
      );
    }
  });

  update();
}

const root = document.querySelector("[data-tool]");
const tool = root && toolBySlug(root.dataset.tool);
if (tool?.generate) wireTool(root, tool);
const checklist = document.querySelector("[data-checklist]");
if (checklist)
  import("./checklist-client.js").then(
    ({ wireChecklist }) => wireChecklist(checklist),
    () => (checklist.querySelector("[hidden]").hidden = false)
  );
