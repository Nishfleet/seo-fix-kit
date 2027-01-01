/** @param {Element | null} page the arriving page, without the app chrome around it @param {string} opened the address that was opened from this page
 * @param {number} top the scroll offset the page is returning to
 * @returns {HTMLElement | undefined} the link to that address, or else the first control that offset puts in view */
export function controlToReturnTo(page, opened, top) {
  const controls = /** @type {HTMLElement[]} */ ([...(page?.querySelectorAll("a[href], button:enabled") || [])]).filter(
    (control) => control.getClientRects().length
  );
  const opener = controls.find(
    (control) =>
      control instanceof HTMLAnchorElement && `${control.pathname}${control.search}${control.hash}` === opened
  );
  return (
    opener ||
    controls.find((control) => {
      const offset = control.getBoundingClientRect().top + window.scrollY - top;
      return offset >= 0 && offset < window.innerHeight;
    })
  );
}
