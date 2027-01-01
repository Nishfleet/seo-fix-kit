(() => {
  if (window.sfkFocusClear) return;
  window.sfkFocusClear = true;
  const GAP = 8;
  let byKeyboard = false;
  addEventListener("keydown", (event) => event.key === "Tab" && (byKeyboard = true), true);
  addEventListener("pointerdown", () => (byKeyboard = false), true);

  const layerOver = (element, x, y) => {
    const hit = document.elementFromPoint(x, y);
    if (!hit || element.contains(hit)) return null;
    for (let node = hit; node && node !== document.body; node = node.parentElement) {
      const { position } = getComputedStyle(node);
      if (position === "sticky" || position === "fixed") return node.contains(element) ? null : node;
    }
    return null;
  };

  const shiftNeeded = (element) => {
    const box = element.getBoundingClientRect();
    if (!box.width || !box.height) return 0;
    const inside = (value, size) => Math.min(Math.max(value, 0), size - 1);
    const across = [box.left + 2, box.left + box.width / 2, box.right - 2].map((x) => inside(x, innerWidth));
    let lift = 0;
    let floor = 0;
    for (const y of [box.top + 1, box.top + box.height / 2, box.bottom - 1].map((at) => inside(at, innerHeight))) {
      for (const x of across) {
        const layer = layerOver(element, x, y);
        if (!layer) continue;
        const cover = layer.getBoundingClientRect();
        if (cover.top + cover.height / 2 < innerHeight / 2) {
          floor = Math.max(floor, cover.bottom);
        } else {
          lift = Math.max(lift, box.bottom - cover.top + GAP);
        }
      }
    }
    if (floor && box.height > innerHeight - floor - GAP && box.bottom > floor + GAP) return 0;
    if (floor) return box.top - floor - GAP;
    return Math.max(0, Math.min(lift, box.top - GAP));
  };

  addEventListener("focusin", ({ target }) => {
    if (!byKeyboard || !(target instanceof Element)) return;
    requestAnimationFrame(() => {
      for (let pass = 0; pass < 3 && document.activeElement === target; pass += 1) {
        const by = shiftNeeded(target);
        if (Math.abs(by) < 1) return;
        const before = window.scrollY;
        window.scrollBy({ top: by, behavior: "instant" });
        if (window.scrollY === before) return;
      }
    });
  });
})();
