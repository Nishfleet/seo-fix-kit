/** @param {HTMLElement} sheet */
export function holdOutside(sheet) {
  const held = [];
  for (let node = sheet; node && node !== document.body && node.parentElement; node = node.parentElement) {
    for (const other of node.parentElement.children) {
      if (other === node || !(other instanceof HTMLElement) || other.inert) continue;
      other.inert = true;
      held.push(other);
    }
  }
  return () => {
    for (const node of held) node.inert = false;
  };
}
