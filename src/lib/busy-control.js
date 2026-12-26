/** @param {import("react").SyntheticEvent} event */
const swallowClick = (event) => event.preventDefault();

/** @param {import("react").SyntheticEvent} event */
const swallowChange = (event) => event.stopPropagation();

const BUSY_PROPS = {
  "aria-disabled": true,
  onClickCapture: swallowClick,
  onChangeCapture: swallowChange,
  readOnly: true
};

/** @param {unknown} busy
 *   @returns the counterpart of BusyButton for inputs, selects, textareas and fieldsets: while busy they are marked
 *   aria-disabled and ignore changes, instead of turning disabled and dropping focus to the page */
export const busyControl = (busy) => (busy ? BUSY_PROPS : {});
