/** @param {{ label: string, children: import("react").ReactNode }} props
 * @description A view's own layout drawn as its loading shape: the text and controls take their places unseen, so what
 * replaces it lands box for box. */
export function GhostView({ label, children }) {
  return (
    <div aria-busy="true" aria-label={label} className="nl-ghost" role="status">
      <div aria-hidden="true" inert>
        {children}
      </div>
    </div>
  );
}
