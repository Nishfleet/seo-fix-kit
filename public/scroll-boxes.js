(() => {
  const SCROLLS = /auto|scroll/;
  const OWN_KEYS = "[role=tablist], [role=menu], [role=menubar], [role=listbox], [role=radiogroup], [role=grid]";
  const FOCUSABLE = "a[href], button, input, select, textarea, summary, iframe";
  const NAMELESS = /^(DIV|PRE|P|SPAN|CODE)$/;
  const BOXES = "[data-scroll-box]";

  const textOf = (node) => (node?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);

  const nameFor = (box) => {
    const inside = textOf(box.querySelector("h1, h2, h3, h4, caption"));
    if (inside) return inside;
    const owner = box.parentElement?.closest("[aria-label], [aria-labelledby]");
    const outside =
      owner?.getAttribute("aria-label") || textOf(document.getElementById(owner?.getAttribute("aria-labelledby")));
    if (outside) return outside;
    return box.tagName === "PRE" ? "Code" : "Scrollable content";
  };

  const give = (box, name, value, added) => {
    if (box.hasAttribute(name)) return;
    box.setAttribute(name, value);
    added.push(name);
  };

  const release = (box) => {
    if (!box.matches(BOXES)) return;
    for (const name of box.dataset.scrollBox.split(" ")) if (name) box.removeAttribute(name);
    box.removeAttribute("data-scroll-box");
    box.removeAttribute("data-more");
    delete box.dataset.scrollFade;
    for (const property of ["mask-image", "mask-composite", "outline-offset"]) box.style.removeProperty(property);
  };

  const fade = (box, edges) => {
    const more = edges.join(" ");
    if (box.dataset.more !== more) box.dataset.more = more;
    const rtl = getComputedStyle(box).direction === "rtl";
    const size = (edge, px) => (edges.includes(edge) ? `${px}px` : "0px");
    const tall = (edge, px) => (edges.includes(edge) ? `min(${px}px, 33%)` : "0px");
    const layer = (side, from, to) => `linear-gradient(to ${side}, transparent, #000 ${from}, #000 calc(100% - ${to}), transparent)`;
    const layers = [];
    if (edges.includes("start") || edges.includes("end"))
      layers.push(layer(rtl ? "left" : "right", size("start", 24), size("end", 32)));
    if (edges.includes("top") || edges.includes("bottom"))
      layers.push(layer("bottom", tall("top", 32), tall("bottom", 72)));
    const image = layers.join(", ");
    if (box.dataset.scrollFade === image && box.style.maskImage) return;
    box.dataset.scrollFade = image;
    box.style.maskImage = image;
    box.style.maskComposite = layers.length > 1 ? "intersect" : "";
  };

  const mark = (box) => {
    const across = box.scrollWidth - box.clientWidth;
    const down = box.scrollHeight - box.clientHeight;
    if ((across <= 1 && down <= 4) || box.clientWidth <= 1 || box.matches("textarea, select, input")) return release(box);
    const style = getComputedStyle(box);
    const sideways = across > 1 && SCROLLS.test(style.overflowX);
    const vertical = down > 4 && SCROLLS.test(style.overflowY);
    if (!sideways && !vertical) return release(box);
    const added = (box.dataset.scrollBox || "").split(" ").filter(Boolean);
    if (!box.matches(OWN_KEYS) && !box.matches(FOCUSABLE) && !box.querySelector(":scope > [role=tab]")) {
      give(box, "tabindex", "0", added);
      if (added.includes("tabindex")) {
        if (NAMELESS.test(box.tagName)) give(box, "role", "group", added);
        if (!box.hasAttribute("aria-labelledby")) give(box, "aria-label", nameFor(box), added);
        box.style.outlineOffset = "-2px";
      }
    }
    if (box.dataset.scrollBox !== added.join(" ")) box.dataset.scrollBox = added.join(" ");
    const at = Math.abs(box.scrollLeft);
    fade(
      box,
      [
        sideways && at > 1 && "start",
        sideways && at < across - 1 && "end",
        vertical && box.scrollTop > 1 && "top",
        vertical && box.scrollTop < down - 1 && "bottom"
      ].filter(Boolean)
    );
  };

  let queued = 0;
  const scan = () => {
    queued = 0;
    for (const box of document.body.querySelectorAll("*")) mark(box);
  };
  const queue = () => {
    queued ||= setTimeout(scan, 60);
  };

  new MutationObserver(queue).observe(document.body, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true
  });
  for (const type of ["resize", "load", "toggle", "input", "transitionend", "animationend"])
    addEventListener(type, queue, true);
  document.addEventListener(
    "scroll",
    (event) => {
      if (event.target instanceof Element && event.target.matches(BOXES)) mark(event.target);
    },
    { capture: true, passive: true }
  );
  document.fonts?.ready.then(queue);
  scan();
})();
