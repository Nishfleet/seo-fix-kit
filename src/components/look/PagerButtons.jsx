import { useLayoutEffect, useRef } from "react";
import { LoadError } from "../AppStates.jsx";

/** @param {{ error: unknown, onRetry: () => unknown }} props @returns why a list's next rows didn't arrive, with the
 *   way to ask again, brought into view beside the pager that was pressed */
export function PageFailed({ error, onRetry }) {
  return (
    <div ref={reveal}>
      <LoadError error={error} message="That page didn’t load." onRetry={onRetry} />
    </div>
  );
}

/** @param {HTMLElement | null} node */
const reveal = (node) => node?.scrollIntoView({ block: "nearest" });

const TOP_BAR_HEIGHT = 60;

/** @param {HTMLElement} node @returns {boolean} whether all of it shows between the top bar and whatever is pinned over
 *   the foot of the screen */
function inView(node) {
  const { top, bottom } = node.getBoundingClientRect();
  const covered = parseFloat(window.getComputedStyle(document.documentElement).scrollPaddingBottom) || 0;
  return top >= TOP_BAR_HEIGHT && bottom <= window.innerHeight - covered;
}

/** @typedef {{ button: HTMLElement, from: number, step: 1 | -1 }} PageTurn a press waiting for its rows */

/** @param {{ className: string, drawn: number, listStart: import("react").RefObject<HTMLElement | null>,
 *   canPrevious: boolean, canNext: boolean, onPrevious: () => void, onNext: () => void,
 *   blockStart?: import("react").RefObject<HTMLElement | null> }}
 *   props @returns Previous and Next for a paged list; a button that can't go anywhere is marked aria-disabled
 *   instead of disabled, so turning to the first or last page leaves focus on the button that was pressed. drawn is the
 *   first row on screen and listStart the list; blockStart is whatever tops the list's block, such as its search box,
 *   when that isn't the list itself. Once a press has drawn its rows, a block that starts above the screen is scrolled
 *   to its start, and if that leaves the pressed button off screen, focus moves to the list */
export function PagerButtons({ className, drawn, listStart, blockStart, canPrevious, canNext, onPrevious, onNext }) {
  const turn = useRef(/** @type {PageTurn | null} */ (null));
  useLayoutEffect(() => {
    const asked = turn.current;
    if (!asked || Math.sign(drawn - asked.from) !== asked.step) return;
    turn.current = null;
    const { button } = asked;
    const focused = document.activeElement;
    const list = listStart.current;
    if (!list || (focused !== button && focused !== document.body)) return;
    const block = blockStart?.current ?? list;
    if (block.getBoundingClientRect().top < TOP_BAR_HEIGHT)
      block.scrollIntoView({ behavior: "instant", block: "start" });
    if (focused === button && !inView(button)) list.focus({ preventScroll: true });
  });
  const ask = (/** @type {1 | -1} */ step, /** @type {HTMLElement} */ button) => {
    turn.current = { button, from: drawn, step };
  };
  return (
    <span className={className}>
      <PagerButton
        enabled={canPrevious}
        onClick={(event) => {
          ask(-1, event.currentTarget);
          onPrevious();
        }}
      >
        Previous
      </PagerButton>
      <PagerButton
        enabled={canNext}
        onClick={(event) => {
          ask(1, event.currentTarget);
          onNext();
        }}
      >
        Next
      </PagerButton>
    </span>
  );
}

/** @param {{ enabled: boolean, onClick: (event: import("react").MouseEvent<HTMLElement>) => void, children: import("react").ReactNode }} props */
function PagerButton({ enabled, onClick, children }) {
  return (
    <button
      aria-disabled={enabled ? undefined : true}
      className="app-button-secondary"
      onClick={enabled ? onClick : undefined}
      type="button"
    >
      {children}
    </button>
  );
}
