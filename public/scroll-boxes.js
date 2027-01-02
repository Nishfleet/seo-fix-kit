(() => {
  const SCROLLS = /auto|scroll/;
  const OWN_KEYS = "[role=tablist], [role=menu], [role=menubar], [role=listbox], [role=radiogroup], [role=grid]";
  const FOCUSABLE = "a[href], button, input, select, textarea, summary, iframe";
  const NAMELESS = /^(DIV|PRE|P|SPAN|CODE)$/;
  const BOXES = "[data-scroll-box]";
  const DIALOGS = "dialog, [role=dialog]";
  const CUE = "rgba(15, 23, 42, 0.22)";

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
    unfade(box);
    box.style.removeProperty("outline-offset");
  };

  const unfade = (box) => {
    delete box.dataset.scrollFade;
    const set = (box.dataset.scrollStyle || "").split(" ").filter(Boolean);
    for (const property of set) box.style.removeProperty(property);
    delete box.dataset.scrollStyle;
    delete box.dataset.scrollShadow;
  };

  const covers = (style) =>
    /absolute|fixed/.test(style.position) ||
    style.backgroundImage !== "none" ||
    !/^(transparent|rgba\(.*, 0\))$/.test(style.backgroundColor);

  const ownShadow = (box, style) => {
    if (box.dataset.scrollStyle?.includes("box-shadow")) return box.dataset.scrollShadow || "";
    return style.boxShadow === "none" ? "" : style.boxShadow;
  };

  const paint = (box, properties) => {
    const names = Object.keys(properties);
    const signature = JSON.stringify(properties);
    if (box.dataset.scrollFade === signature && (!names.length || box.style.getPropertyValue(names[0]))) return;
    unfade(box);
    if (!names.length) return;
    for (const name of names) box.style.setProperty(name, properties[name]);
    box.dataset.scrollStyle = names.join(" ");
    box.dataset.scrollFade = signature;
  };

  const measure = (box) => {
    if (box.checkVisibility && !box.checkVisibility({ contentVisibilityAuto: true })) return null;
    const across = box.scrollWidth - box.clientWidth;
    const down = box.scrollHeight - box.clientHeight;
    if ((across <= 1 && down <= 4) || box.clientWidth <= 1 || box.matches("textarea, select, input")) return null;
    const style = getComputedStyle(box);
    const sideways = across > 1 && SCROLLS.test(style.overflowX);
    const vertical = down > 4 && SCROLLS.test(style.overflowY);
    if (!sideways && !vertical) return null;
    const at = Math.abs(box.scrollLeft);
    const hidden = {
      start: sideways ? at : 0,
      end: sideways ? across - at : 0,
      top: vertical ? box.scrollTop : 0,
      bottom: vertical ? down - box.scrollTop : 0
    };
    return {
      hidden,
      covers: covers(style) || !!box.closest(DIALOGS),
      shadow: ownShadow(box, style),
      rtl: style.direction === "rtl",
      focused: box === document.activeElement && box.matches(":focus-visible")
    };
  };

  const cueFor = ({ hidden, covers: painted, shadow, rtl, focused }) => {
    const more = Object.keys(hidden).filter((edge) => hidden[edge] > 1);
    if (painted || shadow) {
      const offsets = { start: "12px 0", end: "-12px 0", top: "0 12px", bottom: "0 -12px" };
      const shadows = more.map((edge) => `inset ${offsets[edge]} 12px -12px ${CUE}`);
      return shadows.length ? { "box-shadow": [...shadows, shadow].filter(Boolean).join(", ") } : {};
    }
    const most = { start: 24, end: 32, top: 32, bottom: 72 };
    const size = (edge) => {
      if (!more.includes(edge)) return "0px";
      if (edge === "start" || edge === "end") return `${most[edge]}px`;
      return `min(${Math.round(Math.min(most[edge], Math.max(hidden[edge], 12)))}px, 33%)`;
    };
    const layer = (side, from, to) => `linear-gradient(to ${side}, transparent, #000 ${from}, #000 calc(100% - ${to}), transparent)`;
    const layers = [];
    if (more.includes("start") || more.includes("end")) layers.push(layer(rtl ? "left" : "right", size("start"), size("end")));
    if (more.includes("top") || more.includes("bottom")) layers.push(layer("bottom", size("top"), size("bottom")));
    const properties = {};
    if (more.includes("top")) properties["scroll-padding-top"] = "32px";
    if (more.includes("bottom")) properties["scroll-padding-bottom"] = "72px";
    if (!layers.length || focused) return properties;
    properties["mask-image"] = layers.join(", ");
    if (layers.length > 1) properties["mask-composite"] = "intersect";
    return properties;
  };

  const apply = (box, found) => {
    if (box.matches(".tool-output-panel pre")) box.tabIndex = found ? 0 : -1;
    if (!found) return release(box);
    let added = (box.dataset.scrollBox || "").split(" ").filter(Boolean);
    const held = box.closest(`.site-header, ${DIALOGS}`) && box.querySelector(FOCUSABLE);
    if (held && added.length) {
      for (const name of added) box.removeAttribute(name);
      box.style.removeProperty("outline-offset");
      added = [];
    }
    if (!held && !box.matches(OWN_KEYS) && !box.matches(FOCUSABLE) && !box.querySelector(":scope > [role=tab]")) {
      give(box, "tabindex", "0", added);
      if (added.includes("tabindex")) {
        if (NAMELESS.test(box.tagName)) give(box, "role", "group", added);
        if (!box.hasAttribute("aria-labelledby")) give(box, "aria-label", nameFor(box), added);
        box.style.outlineOffset = "-2px";
      }
    }
    if (box.dataset.scrollBox !== added.join(" ")) box.dataset.scrollBox = added.join(" ");
    const more = Object.keys(found.hidden)
      .filter((edge) => found.hidden[edge] > 1)
      .join(" ");
    if (box.dataset.more !== more) box.dataset.more = more;
    paint(box, cueFor(found));
    if (box.dataset.scrollStyle?.includes("box-shadow")) box.dataset.scrollShadow = found.shadow;
  };

  const mark = (box) => apply(box, measure(box));

  const clips = (node, box, reach) => {
    const style = getComputedStyle(node);
    const painted =
      style.maskImage !== "none" || style.contentVisibility === "auto" || /paint|strict|content/.test(style.contain);
    const across = painted || style.overflowX !== "visible";
    const down = painted || style.overflowY !== "visible";
    if (!across && !down) return false;
    const outer = node.getBoundingClientRect();
    const inside = (side) => parseFloat(style[`border${side}Width`]) - 0.5;
    return (
      (across &&
        (box.left - reach < outer.left + inside("Left") || box.right + reach > outer.right - inside("Right"))) ||
      (down && (box.top - reach < outer.top + inside("Top") || box.bottom + reach > outer.bottom - inside("Bottom")))
    );
  };

  const inset = new WeakSet();
  const keepRing = (element) => {
    if (!element.matches(":focus-visible")) return;
    const strip = element.parentElement?.closest(BOXES);
    if (strip && strip.scrollWidth - strip.clientWidth > 1 && getComputedStyle(strip).maskImage !== "none")
      element.scrollIntoView({ block: "nearest", inline: "center", behavior: "instant" });
    const style = getComputedStyle(element);
    const width = parseFloat(style.outlineWidth);
    const reach = width + parseFloat(style.outlineOffset);
    if (style.outlineStyle === "none" || reach <= 0) return;
    const box = element.getBoundingClientRect();
    for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
      if (!clips(node, box, reach)) continue;
      element.style.outlineOffset = `${-width}px`;
      inset.add(element);
      return;
    }
  };

  let sheets = 0;
  let selector = "";
  const scrollingSelector = () => {
    if (sheets === document.styleSheets.length && selector) return selector;
    sheets = document.styleSheets.length;
    const found = new Set(["pre", "[style*=overflow]", BOXES]);
    const read = (rules) => {
      for (const rule of rules) {
        if (rule.cssRules?.length) read(rule.cssRules);
        const style = rule.style;
        if (!rule.selectorText || !style) continue;
        if (!SCROLLS.test(`${style.overflow} ${style.overflowX} ${style.overflowY}`)) continue;
        try {
          document.querySelector(rule.selectorText);
          found.add(rule.selectorText);
        } catch {
          continue;
        }
      }
    };
    for (const sheet of document.styleSheets) {
      try {
        read(sheet.cssRules);
      } catch {
        continue;
      }
    }
    selector = [...found].join(", ");
    return selector;
  };

  let queued = 0;
  const scan = () => {
    queued = 0;
    const boxes = [...document.body.querySelectorAll(scrollingSelector())];
    const found = boxes.map(measure);
    boxes.forEach((box, index) => apply(box, found[index]));
    observer.takeRecords();
  };
  const queue = () => {
    queued ||= setTimeout(scan, 60);
  };

  const observer = new MutationObserver(queue);
  observer.observe(document.body, {
    attributes: true,
    characterData: true,
    childList: true,
    subtree: true
  });
  for (const type of ["resize", "load", "toggle", "input", "transitionend", "animationend", "contentvisibilityautostatechange"])
    addEventListener(type, queue, true);
  for (const type of ["focusin", "focusout"])
    document.addEventListener(type, ({ target }) => {
      if (!(target instanceof Element)) return;
      if (inset.delete(target)) target.style.removeProperty("outline-offset");
      requestAnimationFrame(() => {
        if (target.matches(BOXES)) mark(target);
        if (target === document.activeElement) keepRing(target);
      });
    });
  document.addEventListener(
    "scroll",
    (event) => {
      if (event.target instanceof Element && event.target.matches(BOXES)) mark(event.target);
    },
    { capture: true, passive: true }
  );
  document.fonts?.ready.then(queue);
  scan();
  if (document.activeElement) keepRing(document.activeElement);
})();
