const GAP = 12;
const MARGIN = 16;
export const TOUR_STEPS = [
  {
    target: ".score-ring",
    title: "Your score",
    text: "Out of 100. It goes up as you fix the problems in this report."
  },
  {
    target: "#report-tab-problems",
    title: "Problems, worst first",
    placement: "above",
    text: "Start with the numbered fixes. Open any problem for the evidence, the exact fix and code you can paste."
  },
  {
    target: ".report-header-actions .report-menu > summary",
    title: "Track every fix",
    text: "The repair board, insights, sharing and Check again are in this menu."
  },
  {
    target: ".report-header-actions .app-button",
    title: "Your next step",
    text: "Get the files that fix these problems. Once your fixes are live, check again and your score updates."
  }
];

export function visibleTarget(selector) {
  const node = document.querySelector(selector);
  return node && node.getClientRects().length ? node : null;
}

/** @param {"below" | "above"} [placement] */
export function placeCard(target, card, viewport, placement = "below") {
  const below = target.bottom + GAP;
  const above = target.top - GAP - card.height;
  const fitsBelow = below + card.height + MARGIN <= viewport.height;
  const fitsAbove = above >= MARGIN;
  const goBelow = placement === "above" ? !fitsAbove && fitsBelow : fitsBelow;
  const lowest = Math.max(MARGIN, viewport.height - card.height - MARGIN);
  const top = Math.min(Math.max(MARGIN, goBelow ? below : above), lowest);
  const centered = target.left + target.width / 2 - card.width / 2;
  const left = Math.min(Math.max(MARGIN, centered), Math.max(MARGIN, viewport.width - card.width - MARGIN));
  return { top: Math.round(top), left: Math.round(left), side: goBelow ? "below" : "above" };
}
