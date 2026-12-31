import { focusInPlace } from "./focus-in-place.js";
import { homesOf, retryWatch } from "./focus-revealed.js";

/** @type {Set<{ homes: HTMLElement[], label: string }>} */
const retries = new Set();

/** @param {HTMLElement[]} homes @returns {boolean} whether focus is still where the retry's disappearing button left it */
const adrift = (homes) => {
  const at = document.activeElement;
  return !at || at === document.body || homes.includes(/** @type {HTMLElement} */ (at));
};

/** @param {HTMLButtonElement | null} node a retry button as it mounts, null as it leaves
 * @description Gives focus back to a retry button that returns because the load failed again. */
function take(node) {
  if (!node) return;
  for (const retry of retries) {
    const home = retry.homes.find((each) => each.isConnected);
    if (retry.label !== node.textContent || !home?.contains(node)) continue;
    retries.delete(retry);
    if (adrift(retry.homes)) focusInPlace(node, { reveal: false });
    return;
  }
}

retryWatch.take = take;

/** @param {HTMLButtonElement} button the retry button that was pressed @param {() => unknown} onRetry starts the load
 *   again and returns a promise that settles when it has
 * @description Runs the retry. If the button is gone once the load settles and has not come back, focuses what replaced
 *   it: the heading of its section, else the page's heading. It waits two frames for that to draw, and leaves focus
 *   alone if something else has taken it. */
export function run(button, onRetry) {
  const retry = { homes: homesOf(button), label: button.textContent || "" };
  retries.add(retry);
  const settled = () =>
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        if (!retries.delete(retry) || button.isConnected || !adrift(retry.homes)) return;
        const region = retry.homes.find((home) => home.isConnected);
        const own = region && region.tagName !== "MAIN" ? region.querySelector("h1, h2, h3") : null;
        const heading = /** @type {HTMLElement | null} */ (own || document.querySelector("main h1"));
        if (!heading) return;
        if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
        focusInPlace(heading, { reveal: false });
      })
    );
  Promise.resolve(onRetry()).then(settled, settled);
}
