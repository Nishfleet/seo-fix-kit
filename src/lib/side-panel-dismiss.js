/** @type {((after: () => void) => void)[]} */
const open = [];

/** @param {(after: () => void) => void} dismiss closes one open panel, then calls what it is given
 * @returns {() => void} lets go of it */
export function holdDismisser(dismiss) {
  open.push(dismiss);
  return () => {
    open.splice(open.indexOf(dismiss), 1);
  };
}

/** @param {() => void} after runs once the panel has closed and its owner has been told
 * @returns {boolean} whether there was a panel open to close */
export function dismissSidePanel(after) {
  const dismiss = open.at(-1);
  dismiss?.(after);
  return Boolean(dismiss);
}
