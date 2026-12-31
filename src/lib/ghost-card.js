/** @param {boolean} ghost @param {string} titleId @param {string} [extra] the card's own class
 * @returns {Record<string, unknown>} a settings card's section props: named by its title, or, while it is drawn as its
 * own loading shape, its text and controls unseen and out of reach */
export function ghostCard(ghost, titleId, extra = "") {
  const className = extra ? `app-card ${extra}` : "app-card";
  return ghost
    ? { "aria-hidden": true, className: `${className} nl-ghost nl-skel-section`, inert: true }
    : { "aria-labelledby": titleId, className };
}
