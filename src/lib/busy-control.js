/** @param {import("react").SyntheticEvent} event */
const swallowClick = (event) => event.preventDefault();

/** @param {import("react").SyntheticEvent} event */
const swallowChange = (event) => event.stopPropagation();

const ignoreChange = () => {};

const BUSY_PROPS = {
  "aria-disabled": true,
  onClickCapture: swallowClick,
  onChange: ignoreChange,
  onChangeCapture: swallowChange,
  readOnly: true
};

/** @param {unknown} busy
 *   @returns the counterpart of BusyButton for inputs, selects, textareas and fieldsets: while busy they are marked
 *   aria-disabled and ignore changes, instead of turning disabled and dropping focus to the page. Spread it after the
 *   element's own props: React runs an element's onChange whatever its capture handler stops, so only replacing the
 *   handler holds the element itself */
export const busyControl = (busy) => (busy ? BUSY_PROPS : {});
