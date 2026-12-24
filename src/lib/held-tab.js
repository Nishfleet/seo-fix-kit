const TABBABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), summary';

export const heldTabSteps = (value) => {
  if (value === "") return 1;
  const steps = Number.parseInt(String(value), 10);
  return Number.isFinite(steps) ? steps : 0;
};

export const heldTabTarget = (items, steps) => {
  if (!items.length || !steps) return null;
  return steps > 0 ? items[Math.min(steps, items.length) - 1] : items[Math.max(items.length + steps, 0)];
};

export function replayHeldTabs(root = document.documentElement) {
  if (!root.hasAttribute("data-held-tab")) return;
  const steps = heldTabSteps(root.getAttribute("data-held-tab"));
  root.removeAttribute("data-held-tab");
  if (document.activeElement !== document.body) return;
  const items = [...document.querySelectorAll(TABBABLE)].filter(
    (element) =>
      element instanceof HTMLElement &&
      element.getClientRects().length > 0 &&
      getComputedStyle(element).visibility !== "hidden" &&
      !element.closest("[inert], [aria-hidden='true'], details:not([open]) > :not(summary)")
  );
  const target = heldTabTarget(items, steps);
  if (target instanceof HTMLElement) target.focus();
}
