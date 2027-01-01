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

/** @param {{ className: string, canPrevious: boolean, canNext: boolean, onPrevious: () => void, onNext: () => void }}
 *   props @returns Previous and Next for a paged list; a button that can't go anywhere is marked aria-disabled
 *   instead of disabled, so turning to the first or last page leaves focus on the button that was pressed. A longer page
 *   than the one left pushes the pager down, so Previous, once pressed, is scrolled back into view */
export function PagerButtons({ className, canPrevious, canNext, onPrevious, onNext }) {
  const pressed = useRef(/** @type {HTMLElement | null} */ (null));
  useLayoutEffect(() => {
    const button = pressed.current;
    pressed.current = null;
    if (button && button === document.activeElement) button.scrollIntoView({ block: "nearest" });
  });
  const turnBack = (/** @type {import("react").MouseEvent<HTMLElement>} */ event) => {
    pressed.current = event.currentTarget;
    onPrevious();
  };
  return (
    <span className={className}>
      <PagerButton enabled={canPrevious} onClick={turnBack}>
        Previous
      </PagerButton>
      <PagerButton enabled={canNext} onClick={onNext}>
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
