import { exampleValues, isFieldVisible, toolBySlug } from "./catalog.js";
import { SERP_LIMITS, estimateTextWidth } from "./generators.js";
import { renderOutput } from "./render.js";
import { loadChecks } from "./live-lazy.js";
import { deadline } from "../deadline.js";
import { publicUrlError } from "../public-check/url.js";

const STORAGE_KEY = "seofixkit.checklist.v1";
export const LIVE_CHECK_WAIT_MS = 60_000;
const UNREACHED = "We could not reach SEO Fix Kit. Check your connection and try again.";
const LIVE_CHECK_TOO_SLOW = `That site took longer than ${LIVE_CHECK_WAIT_MS / 1000} seconds to check, so we stopped waiting. Try again, or check that it loads in a browser.`;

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
    values[field.name] = control.type === "checkbox" ? control.checked : control.value;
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

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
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
}

function flash(button, label) {
  const original = button.dataset.label || button.textContent;
  button.dataset.label = original;
  button.textContent = label;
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
  let lastCode = "";
  let lastFilename = "";
  let lastHtml = "";
  let edited = false;

  let liveData = null;
  let liveFor = "";
  let busy = false;

  let loaded = !tool.live;
  let loading = null;
  const load = () => {
    loading ||= loadChecks().then(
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
  if (tool.live) load().catch(() => {});

  function update() {
    if (!loaded) return;
    const values = readValues(form, tool);
    if (tool.live && values.url !== liveFor) liveData = null;
    for (const field of tool.fields) {
      const wrapper = form.querySelector(`[data-field="${field.name}"]`);
      if (wrapper) wrapper.hidden = !isFieldVisible(field, values);
    }
    const result = tool.generate(values, measure, liveData);
    for (const field of tool.fields)
      if (field.refusable)
        showFieldError(field.name, result.notes.find((note) => note.field === field.name)?.text || "");
    lastCode = result.code;
    lastFilename = result.filename;
    const html = renderOutput(result, { measure, countTips: newLook });
    if (html === lastHtml) return;
    lastHtml = html;
    output.innerHTML = html;
    if (edited) loadImages(output);
    const errors = result.notes.filter((note) => note.level === "error").length;
    const failedRun = result.notes.some((note) => note.level === "fail");
    if (edited)
      live.textContent = result.unreached
        ? "Couldn’t check that address."
        : failedRun
          ? "The check didn’t run."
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
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const done = submitTool();
    if (event.agentInvoked && typeof event.respondWith === "function") event.respondWith(done);
  });

  async function submitTool() {
    if (!tool.live) {
      update();
      return agentResult();
    }
    const button = form.querySelector("[data-tool-run]");
    const values = readValues(form, tool);
    const address = String(values.url || "").trim();
    const invalid = publicUrlError(address);
    if (invalid) {
      showFieldError("url", invalid);
      form.querySelector("input")?.focus();
      return invalid;
    }
    if (busy) return "A check is already running.";
    busy = true;
    const label = button.innerHTML;
    button.setAttribute("aria-disabled", "true");
    button.textContent = live.textContent = "Checking…";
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
    if (limit.stopped() === "cancelled") {
      busy = false;
      button.removeAttribute("aria-disabled");
      button.innerHTML = label;
      button.focus();
      lastHtml = "";
      if (loaded) update();
      else output.innerHTML = waitingHtml;
      live.textContent = "Check cancelled.";
      return "Check cancelled.";
    }
    if (limit.stopped()) liveData = { error: LIVE_CHECK_TOO_SLOW, server: 1 };
    liveFor = values.url;
    showFieldError("url", liveData?.invalid ? liveData.error || "" : "");
    busy = false;
    button.removeAttribute("aria-disabled");
    button.innerHTML = label;
    if (document.activeElement === document.body) button.focus();
    edited = true;
    lastHtml = "";
    if (loaded) update();
    else showUnreached();
    revealResult();
    if (newLook) announceResult();
    return agentResult();
  }

  function revealResult() {
    const status = output.querySelector(".tool-status");
    if (!status) return;
    const target = (newLook && output.closest(".tool-output-panel")) || status;
    const { top } = target.getBoundingClientRect();
    const floor = Math.max(0, document.querySelector(".site-header")?.getBoundingClientRect().bottom ?? 0);
    if (top >= floor && top <= window.innerHeight / 3) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({ block: "start", behavior: still ? "auto" : "smooth" });
  }

  function announceResult() {
    const status = String(output.querySelector(".tool-status")?.textContent || "").trim();
    const errors = output.querySelectorAll(".note-error").length;
    if (status) live.textContent = `${status}.${errors ? ` ${errors} thing${errors === 1 ? "" : "s"} to fix.` : ""}`;
  }

  function agentResult() {
    if (liveData?.error) return liveData.error;
    const notes = String(output.textContent || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 4000);
    return lastCode ? `${notes}\n\n${lastFilename || "Output"}:\n${lastCode}` : notes;
  }

  root.querySelector("[data-tool-clear]")?.addEventListener("click", () => {
    for (const field of tool.fields) {
      const control = form.elements.namedItem(field.name);
      if (control && control.tagName !== "SELECT") control.value = "";
    }
    fitAll();
    update();
    form.querySelector("input, textarea")?.focus();
  });
  root.querySelector("[data-tool-example]")?.addEventListener("click", () => {
    if (busy) return;
    const values = exampleValues(tool, readValues(form, tool));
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
      flash(copy, (await copyText(lastCode)) ? "Copied" : "Press Ctrl+C");
      return;
    }
    const download = event.target.closest("[data-download]");
    if (download) {
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([lastCode], { type: "text/plain;charset=utf-8" }));
      link.download = lastFilename || download.dataset.download;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      flash(download, "Downloaded");
    }
  });

  update();
}

function readTicks() {
  try {
    return new Set(JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"));
  } catch {
    return new Set();
  }
}

function writeTicks(ticks) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...ticks]));
  } catch {
    // upstream: https://developer.mozilla.org/en-US/docs/Web/API/Storage_API#private_browsing_incognito_mode — private windows can refuse storage, so ticks then last for this visit only.
  }
}

function wireChecklist(root) {
  const ticks = readTicks();
  const boxes = [...root.querySelectorAll('input[type="checkbox"]')];
  const done = root.querySelector("[data-done]");
  const bar = root.querySelector("[data-bar]");
  const progress = root.querySelector('[role="progressbar"]');

  function refresh() {
    const checked = boxes.filter((box) => box.checked).length;
    done.textContent = String(checked);
    bar.style.width = `${(checked / boxes.length) * 100}%`;
    progress.setAttribute("aria-valuenow", String(checked));
    for (const group of root.querySelectorAll("[data-group]")) {
      const inGroup = [...group.querySelectorAll('input[type="checkbox"]')];
      group.querySelector("[data-group-count]").textContent =
        `${inGroup.filter((box) => box.checked).length}/${inGroup.length}`;
    }
  }

  for (const box of boxes) {
    box.checked = ticks.has(box.name);
    box.addEventListener("change", () => {
      if (box.checked) ticks.add(box.name);
      else ticks.delete(box.name);
      writeTicks(ticks);
      refresh();
    });
  }
  root.querySelector("[data-reset-checklist]")?.addEventListener("click", () => {
    ticks.clear();
    writeTicks(ticks);
    for (const box of boxes) box.checked = false;
    refresh();
  });
  refresh();
}

const root = document.querySelector("[data-tool]");
const tool = root && toolBySlug(root.dataset.tool);
if (tool?.generate) wireTool(root, tool);
const checklist = document.querySelector("[data-checklist]");
if (checklist) wireChecklist(checklist);
