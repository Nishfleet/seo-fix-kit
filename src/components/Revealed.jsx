import { focusRevealed } from "../lib/focus-revealed.js";

/** @param {{ label: string, children: import("react").ReactNode }} props
 *   @returns what a reveal button opened, holding focus from the loading state through to the result */
export function Revealed({ label, children }) {
  return (
    <div aria-label={label} className="revealed" ref={focusRevealed} role="group" tabIndex={-1}>
      {children}
    </div>
  );
}
