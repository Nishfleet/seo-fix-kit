/** @param {import("react").MouseEvent} event @returns {boolean} true for a plain click on the row itself: not on a link,
 *   button or field inside it, which does its own work, and not with a key held that asks the browser for a new tab or
 *   window */
function opensRow(event) {
  return !(
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey ||
    /** @type {Element} */ (event.target).closest("a, button, input, select, textarea, label")
  );
}

/** @param {{ onOpen: () => void, className?: string, children?: import("react").ReactNode, [key: string]: unknown }} props
 */
export function ClickRow({ onOpen, className = "", children, ...rest }) {
  return (
    <tr
      {...rest}
      className={className ? `${className} nl-click-row` : "nl-click-row"}
      onClick={(event) => {
        if (opensRow(event)) onOpen();
      }}
    >
      {children}
    </tr>
  );
}
