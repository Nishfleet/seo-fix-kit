(() => {
  const CF_BEACON = "https://static.cloudflareinsights.com/beacon.min.js";
  const CF_BEACON_TOKEN = "4692ceed980d464dbccab65e016a6b7e";
  const rumKey = document.currentScript?.dataset.rum || "";
  // Error and maintenance pages set data-no-chat: the launcher would cover their card on a phone, and in maintenance its API is closed.
  const chat = !document.currentScript?.hasAttribute("data-no-chat");
  const afterLoad = (run) => {
    const idle = () => (window.requestIdleCallback ? requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 1));
    if (document.readyState === "complete") idle();
    else addEventListener("load", idle, { once: true });
  };
  afterLoad(() => {
    const scripts = [["/scroll-boxes.js", {}]];
    if (chat) scripts.push(["/chat.js", {}]);
    if (rumKey) scripts.push(["/rum.js", { key: rumKey }]);
    if (rumKey && location.hostname === "seofixkit.com" && !document.querySelector("script[data-cf-beacon]")) {
      scripts.push([CF_BEACON, { cfBeacon: JSON.stringify({ token: CF_BEACON_TOKEN, spa: false }) }]);
    }
    for (const [src, data] of scripts) {
      const script = document.createElement("script");
      script.src = src;
      Object.assign(script.dataset, data);
      document.body.append(script);
    }
  });

  // First touch for sign-up attribution; same shape as captureFirstTouch in src/lib/browser.js.
  try {
    const key = "seofixkit_first_touch";
    if (!sessionStorage.getItem(key)) {
      const params = new URLSearchParams(location.search);
      const utm = {};
      for (const name of ["source", "medium", "campaign", "term", "content"]) utm[name] = params.get(`utm_${name}`) || "";
      const ref = params.get("ref") || "";
      let firstReferrer = "";
      try {
        const url = new URL(document.referrer);
        if (url.host !== location.host) firstReferrer = url.origin + url.pathname;
      } catch {}
      if (ref || firstReferrer || Object.values(utm).some(Boolean)) {
        sessionStorage.setItem(key, JSON.stringify({ utm, ref, firstReferrer, landingPath: location.pathname + location.search }));
      }
    }
  } catch {}

  const groups = [...document.querySelectorAll("[data-nav-group]")];

  function setGroup(group, open) {
    group.querySelector("button").setAttribute("aria-expanded", String(open));
    group.toggleAttribute("data-open", open);
  }

  function closeGroups(except) {
    for (const group of groups) if (group !== except) setGroup(group, false);
  }

  const hoverable = window.matchMedia("(hover: hover) and (pointer: fine) and (min-width: 961px)");

  for (const group of groups) {
    const trigger = group.querySelector("button");
    let leaveTimer;
    let hovered = false;
    trigger.addEventListener("click", (event) => {
      const pinned = hovered;
      hovered = false;
      if (hoverable.matches && pinned && trigger.getAttribute("aria-expanded") === "true") return;
      const open = trigger.getAttribute("aria-expanded") !== "true";
      closeGroups(group);
      setGroup(group, open);
    });
    let enterTimer;
    group.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse" || !hoverable.matches) return;
      clearTimeout(leaveTimer);
      if (group.hasAttribute("data-open")) return;
      const open = () => {
        closeGroups(group);
        hovered = true;
        setGroup(group, true);
      };
      if (groups.some((other) => other !== group && other.hasAttribute("data-open"))) enterTimer = setTimeout(open, 160);
      else open();
    });
    group.addEventListener("pointerleave", (event) => {
      if (event.pointerType !== "mouse" || !hoverable.matches) return;
      clearTimeout(enterTimer);
      hovered = false;
      leaveTimer = setTimeout(() => {
        if (!group.contains(document.activeElement) || document.activeElement === trigger) setGroup(group, false);
      }, 180);
    });
    group.addEventListener("focusout", (event) => {
      if (!hoverable.matches && event.relatedTarget?.closest?.("#site-nav")) return;
      if (!group.contains(event.relatedTarget)) setGroup(group, false);
    });
  }

  document.addEventListener("click", (event) => {
    if (!event.target.closest("[data-nav-group]")) closeGroups();
  });

  const button = document.querySelector("[data-site-menu]");
  const nav = button && document.getElementById(button.getAttribute("aria-controls"));

  const focusables = () =>
    [...nav.querySelectorAll("a[href], button:not([disabled])")].filter((element) => element.offsetParent !== null);

  function focusInMenu(element) {
    element.focus({ preventScroll: true });
    if (!nav?.contains(element)) return;
    const panel = nav.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    nav.scrollTop += Math.min(0, box.top - panel.top - 4) + Math.max(0, box.bottom - panel.bottom + 4);
  }

  const sheet = button?.closest(".site-header-inner");
  const shut = new Set();

  function setOpen(open, byPointer = false) {
    button.setAttribute("aria-expanded", String(open));
    nav.toggleAttribute("data-open", open);
    if (sheet)
      for (const [name, value] of [
        ["role", "dialog"],
        ["aria-modal", "true"],
        ["aria-label", "Menu"]
      ])
        if (open) sheet.setAttribute(name, value);
        else sheet.removeAttribute(name);
    for (const node of open ? document.body.children : []) {
      if (node.contains(button) || node.inert) continue;
      node.inert = true;
      shut.add(node);
    }
    if (!open) {
      for (const node of shut) node.inert = false;
      shut.clear();
    }
    if (open) (byPointer ? button : focusables()[0])?.focus({ preventScroll: true });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Tab" || !nav || button.getAttribute("aria-expanded") !== "true") return;
    const items = [...focusables(), button];
    const index = items.indexOf(document.activeElement);
    if (index === -1) return;
    event.preventDefault();
    focusInMenu(items[event.shiftKey ? (index === 0 ? items.length - 1 : index - 1) : (index + 1) % items.length]);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const openGroup =
      groups.find((group) => group.contains(document.activeElement) && group.hasAttribute("data-open")) ||
      groups.find((group) => group.hasAttribute("data-open"));
    if (openGroup) {
      setGroup(openGroup, false);
      focusInMenu(openGroup.querySelector("button"));
    } else if (nav && button.getAttribute("aria-expanded") === "true") {
      setOpen(false);
      button.focus({ preventScroll: true });
    }
  });

  if (!nav) return;
  button.addEventListener("click", (event) => setOpen(button.getAttribute("aria-expanded") !== "true", event.detail > 0));
  window.matchMedia("(min-width: 961px)").addEventListener("change", () => {
    setOpen(false);
    closeGroups();
  });
})();
