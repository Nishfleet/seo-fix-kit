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
    text: "Open any problem for the evidence, the exact fix and code you can paste."
  },
  {
    target: "#report-tab-repair",
    title: "Track every fix",
    text: "Assign problems to teammates, draft changes and follow each one until it’s proved fixed."
  },
  {
    target: ".report-header-actions .app-button",
    title: "Check again",
    text: "Once your fixes are live, run the audit again. Fixed problems drop off and your score updates."
  }
];

export function visibleTarget(selector) {
  const node = document.querySelector(selector);
  return node && node.getClientRects().length ? node : null;
}

export function placeCard(target, card, viewport) {
  const below = target.bottom + GAP;
  const fitsBelow = below + card.height + MARGIN <= viewport.height;
  const top = fitsBelow ? below : Math.max(MARGIN, target.top - GAP - card.height);
  const centered = target.left + target.width / 2 - card.width / 2;
  const left = Math.min(Math.max(MARGIN, centered), Math.max(MARGIN, viewport.width - card.width - MARGIN));
  return { top: Math.round(top), left: Math.round(left), side: fitsBelow ? "below" : "above" };
}
