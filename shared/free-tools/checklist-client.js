const STORAGE_KEY = "seofixkit.checklist.v1";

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

export function wireChecklist(root) {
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

  const reset = root.querySelector("[data-reset-checklist]");
  const undo = document.createElement("p");
  undo.className = "checklist-undo";
  undo.setAttribute("role", "status");
  reset?.after(undo);

  for (const box of boxes) {
    box.checked = ticks.has(box.name);
    box.addEventListener("change", () => {
      undo.replaceChildren();
      if (box.checked) ticks.add(box.name);
      else ticks.delete(box.name);
      writeTicks(ticks);
      refresh();
    });
  }
  const setTicks = (names) => {
    ticks.clear();
    for (const name of names) ticks.add(name);
    writeTicks(ticks);
    for (const box of boxes) box.checked = ticks.has(box.name);
    refresh();
  };
  const held = root.querySelector(".checklist-progress");
  new ResizeObserver(() => root.style.setProperty("--held", `${held.offsetHeight}px`)).observe(held);

  let clearedAt = 0;
  const phone = window.matchMedia("(max-width: 640px)");
  window.addEventListener(
    "scroll",
    () => {
      if (!phone.matches || undo.contains(document.activeElement)) return;
      if (Math.abs(window.scrollY - clearedAt) > window.innerHeight / 2) undo.replaceChildren();
    },
    { passive: true }
  );

  reset?.addEventListener("click", () => {
    const cleared = [...ticks];
    if (!cleared.length) return;
    setTicks([]);
    clearedAt = window.scrollY;
    const back = document.createElement("button");
    back.type = "button";
    back.className = "btn btn-secondary btn-sm";
    back.textContent = "Undo";
    back.addEventListener("click", () => {
      setTicks(cleared);
      undo.textContent = "Ticks restored.";
      reset.focus();
    });
    undo.replaceChildren(`Cleared ${cleared.length} tick${cleared.length === 1 ? "" : "s"}. `, back);
  });
  refresh();
}
