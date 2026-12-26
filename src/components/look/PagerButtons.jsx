/** @param {{ className: string, canPrevious: boolean, canNext: boolean, onPrevious: () => void, onNext: () => void }}
 *   props @returns Previous and Next for a paged list; a button that can't go anywhere is marked aria-disabled
 *   instead of disabled, so turning to the first or last page leaves focus on the button that was pressed */
export function PagerButtons({ className, canPrevious, canNext, onPrevious, onNext }) {
  return (
    <span className={className}>
      <PagerButton enabled={canPrevious} onClick={onPrevious}>
        Previous
      </PagerButton>
      <PagerButton enabled={canNext} onClick={onNext}>
        Next
      </PagerButton>
    </span>
  );
}

/** @param {{ enabled: boolean, onClick: () => void, children: import("react").ReactNode }} props */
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
