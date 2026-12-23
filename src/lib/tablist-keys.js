const STEPS = {
  horizontal: { ArrowRight: 1, ArrowLeft: -1 },
  vertical: { ArrowDown: 1, ArrowUp: -1 }
};

export function nextTabIndex({ key, index, count, vertical = false, rtl = false }) {
  if (count < 2 || index < 0) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const step = STEPS[vertical ? "vertical" : "horizontal"][key];
  if (!step) return -1;
  const direction = !vertical && rtl ? -step : step;
  return (index + direction + count) % count;
}

export function moveInTablist(event) {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const target = event.target;
  const tab = target instanceof Element ? target.closest('[role="tab"]') : null;
  const list = tab?.closest('[role="tablist"]');
  if (!tab || !list) return;
  const tabs = [...list.querySelectorAll('[role="tab"]')].filter(
    (entry) =>
      entry.closest('[role="tablist"]') === list &&
      !entry.hasAttribute("disabled") &&
      entry.getAttribute("aria-disabled") !== "true" &&
      entry.getClientRects().length > 0
  );
  const index = nextTabIndex({
    key: event.key,
    index: tabs.indexOf(tab),
    count: tabs.length,
    vertical: list.getAttribute("aria-orientation") === "vertical",
    rtl: getComputedStyle(list).direction === "rtl"
  });
  const next = tabs[index];
  if (!(next instanceof HTMLElement) || next === tab) return;
  event.preventDefault();
  next.focus();
  next.click();
}
