(() => {
  if (window.sfkFocusClear) return;
  window.sfkFocusClear = true;
  const GAP = 8;
  const RING = 4;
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

  const pinned = (element) => {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      const { position } = getComputedStyle(node);
      if (position === "sticky" || position === "fixed") return true;
    }
    return false;
  };

  const nudge = (start, end, from, to) => {
    if (end - start > to - from) return 0;
    if (start < from) return start - from;
    return end > to ? end - to : 0;
  };

  const scrollStrips = (element) => {
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      if (node.scrollWidth <= node.clientWidth) continue;
      const style = getComputedStyle(node);
      if (!/auto|scroll/.test(style.overflowX)) continue;
      const box = element.getBoundingClientRect();
      const edge = node.getBoundingClientRect().left + node.clientLeft;
      const fade = /calc\(100% - ([\d.]+)px\)/.exec(style.maskImage)?.[1];
      const before = parseFloat(style.scrollPaddingLeft) || 0;
      const after = Math.max(parseFloat(style.scrollPaddingRight) || 0, Number(fade || 0));
      const from = Math.max(edge, 0);
      const to = Math.min(edge + node.clientWidth, innerWidth);
      const start = box.left - RING;
      const end = box.right + RING;
      const by = nudge(start, end, from + before, to - after) || nudge(start, end, from, to);
      if (by) node.scrollBy({ left: by, behavior: "instant" });
    }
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
    const head = layerOver(element, inside(box.left + box.width / 2, innerWidth), 1)?.getBoundingClientRect();
    const ceiling = head && head.top + head.height / 2 < innerHeight / 2 ? head.bottom : 0;
    if (!pinned(element) && box.height <= innerHeight - ceiling - 2 * GAP) {
      if (box.top < 0) return box.top - ceiling - GAP;
      if (box.bottom > innerHeight) lift = Math.max(lift, box.bottom - innerHeight + GAP);
    }
    return Math.max(0, Math.min(lift, box.top - ceiling - GAP));
  };

  addEventListener("focusin", ({ target }) => {
    if (!byKeyboard || !(target instanceof Element)) return;
    requestAnimationFrame(() => {
      if (document.activeElement !== target) return;
      scrollStrips(target);
      for (let pass = 0; pass < 3 && document.activeElement === target; pass += 1) {
        const by = shiftNeeded(target);
        if (Math.abs(by) < 1) return;
        const before = window.scrollY;
        const at = target.getBoundingClientRect().top;
        window.scrollBy({ top: by, behavior: "instant" });
        if (window.scrollY === before) return;
        if (Math.abs(target.getBoundingClientRect().top - at) < 1) {
          window.scrollTo({ top: before, behavior: "instant" });
          return;
        }
      }
    });
  });
})();
