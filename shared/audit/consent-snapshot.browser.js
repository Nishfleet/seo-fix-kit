/** @typedef {import("./consent-snapshot.browser.js").Rgb} Rgb */
/** @typedef {import("./consent-snapshot.browser.js").ConsentButton} ConsentButton */
/** @typedef {import("./consent-snapshot.browser.js").TcfData} TcfData */
/** @typedef {import("./consent-snapshot.browser.js").TcfResult} TcfResult */
/** @typedef {import("./consent-snapshot.browser.js").SnapshotArgs} SnapshotArgs */
/** @typedef {import("./consent-snapshot.browser.js").ConsentSnapshot} ConsentSnapshot */
/** @typedef {(command: string, version: number, callback: (data: TcfData | null | undefined) => void) => void} TcfApi */
/** @typedef {typeof globalThis & { __sfkReject?: HTMLElement, googletag?: { apiReady?: boolean }, adsbygoogle?: unknown, __tcfapi?: TcfApi, navigator: Navigator & { globalPrivacyControl?: boolean } }} PageGlobals */

/** @description Reads the cookie banner, cookies, storage keys, opt-out link, GPC confirmation, publisher ad tags and TCF answer of the page it runs in, for probeConsent in shared/consent-audit.js. Playwright sends only its source to the browser, so it must stay self-contained: browser globals, its own locals and the word lists passed in.
 * @param {SnapshotArgs} args The button words, the TCF wait and the patterns, as consent-audit.js builds them.
 * @returns {Promise<ConsentSnapshot>} */
export function snapshotPage({
  accept,
  reject,
  settings,
  shortExact,
  tcfTimeoutMs,
  gpcPattern,
  optOutPattern,
  adPath
}) {
  /** @description The page's own globals plus the ones a CMP (__tcfapi, as the IAB TCF v2 spec defines it), Google's ad tags and this probe add. */
  const pageGlobals = /** @type {PageGlobals} */ (globalThis);
  /** @param {Document | Element | ShadowRoot} root @param {string} selector */
  const all = (root, selector) => {
    /** @type {HTMLElement[]} */
    const found = [];
    /** @param {Document | Element | ShadowRoot | null | undefined} node */
    const visit = (node) => {
      if (!node?.querySelectorAll) return;
      /** @description Banner and button matches are read as HTML elements; an SVG match has no innerText, which reads as empty. */
      found.push(.../** @type {NodeListOf<HTMLElement>} */ (node.querySelectorAll(selector)));
      for (const element of node.querySelectorAll("*")) if (element.shadowRoot) visit(element.shadowRoot);
    };
    visit(root);
    return found;
  };
  /** @param {Element} element */
  const visible = (element) => {
    const rect = element.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    const style = getComputedStyle(element);
    return style.visibility !== "hidden" && style.display !== "none" && Number(style.opacity) > 0.05;
  };
  /** @param {string} value @returns {(Rgb & { a: number }) | null} */
  const parseColor = (value) => {
    const parts =
      String(value)
        .match(/[\d.]+/g)
        ?.map(Number) || [];
    if (parts.length < 3) return null;
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1 };
  };
  /** @description A document root has no host, which reads as undefined and falls through to null. @param {Element} element @returns {Element | null} */
  const parentOf = (element) =>
    element.parentElement || /** @type {ShadowRoot | undefined} */ (element.getRootNode?.())?.host || null;
  /** @param {Element} element @returns {Rgb} */
  const backgroundOf = (element) => {
    for (let node = /** @type {Element | null} */ (element); node; node = parentOf(node)) {
      const color = parseColor(getComputedStyle(node).backgroundColor);
      if (color && color.a > 0.5) return color;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  /** @param {Rgb} color */
  const luminance = ({ r, g, b }) => {
    /** @param {number} value */
    const channel = (value) => {
      const c = value / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  };
  /** @param {Rgb} a @param {Rgb} b */
  const contrast = (a, b) => {
    const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return Math.round(((high + 0.05) / (low + 0.05)) * 100) / 100;
  };
  /** @param {unknown} text */
  const normalize = (text) =>
    String(text || "")
      .toLowerCase()
      .replace(/[‘’]/g, "'")
      .replace(/[^\p{L}\p{M}\p{N}' -]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  /** @param {string} label @param {string} phrase */
  const has = (label, phrase) =>
    shortExact.includes(phrase) ? label === phrase || label.startsWith(`${phrase} `) : label.includes(phrase);
  /** @param {string} text */
  const classify = (text) => {
    const label = normalize(text);
    if (!label || label.length > 48) return "";
    if (reject.some((phrase) => has(label, phrase))) return "reject";
    if (settings.some((phrase) => label.includes(phrase))) return "settings";
    if (accept.some((phrase) => has(label, phrase))) return "accept";
    return "";
  };
  const COOKIE_TEXT =
    /cookie|consent|gdpr|datenschutz|confidentialité|privacidad|privacy|プライバシー|クッキー|쿠키|隐私|ملفات تعريف الارتباط|कुकी|çerez|ciasteczk|integritet|privacybeleid/i;
  const CMP_SELECTORS = [
    "#onetrust-banner-sdk",
    "#CybotCookiebotDialog",
    "#didomi-notice",
    "#didomi-host",
    "#usercentrics-root",
    "#usercentrics-cmp-ui",
    ".qc-cmp2-container",
    "#truste-consent-track",
    ".iubenda-cs-container",
    "#cmplz-cookiebanner-container",
    ".cky-consent-container",
    "#cookie-law-info-bar",
    "#BorlabsCookieBox",
    ".osano-cm-window",
    "#termly-code-snippet-support",
    ".cc-window",
    "#cookiescript_injected",
    ".klaro",
    "#axeptio_overlay",
    "[id*='cookie' i][role='dialog']",
    "[class*='cookie' i][role='dialog']",
    "[aria-label*='cookie' i]",
    "[aria-label*='consent' i]"
  ];
  const buttonSelector = "button, a, [role='button'], input[type='button'], input[type='submit']";
  /** @param {Document | Element | ShadowRoot} root */
  const buttonsIn = (root) =>
    all(root, buttonSelector)
      .filter(visible)
      .map((element) => ({
        element,
        text:
          element.innerText ||
          /** @type {HTMLInputElement} */ (element).value ||
          element.getAttribute("aria-label") ||
          ""
      }));
  /** @type {HTMLElement | null} */
  let banner = null;
  for (const selector of CMP_SELECTORS) {
    const candidate = all(document, selector).find(
      (element) => visible(element) || (element.shadowRoot && buttonsIn(element.shadowRoot).length)
    );
    if (candidate) {
      banner = candidate;
      break;
    }
  }
  if (!banner) {
    const overlays = all(document, "body *").filter((element) => {
      const style = getComputedStyle(element);
      const overlay =
        ["fixed", "sticky"].includes(style.position) ||
        element.getAttribute("role") === "dialog" ||
        element.getAttribute("aria-modal") === "true";
      if (!overlay || !visible(element)) return false;
      const text = (element.innerText || "").slice(0, 4000);
      return COOKIE_TEXT.test(text) && buttonsIn(element).length > 0;
    });
    banner =
      overlays.find(
        (element) =>
          !overlays.some((other) => other !== element && other.contains(element) && other.innerText.length < 4000)
      ) ||
      overlays[0] ||
      null;
  }
  const bannerBackground = banner ? backgroundOf(banner) : null;
  const buttons = banner
    ? [...buttonsIn(banner), ...(banner.shadowRoot ? buttonsIn(banner.shadowRoot) : [])]
        .map(({ element, text }) => {
          const kind = classify(text);
          if (!kind) return null;
          /** @description Buttons are read only once a banner was found, and backgroundOf always returns a colour. */
          const background = /** @type {Rgb} */ (bannerBackground);
          const rect = element.getBoundingClientRect();
          const style = getComputedStyle(element);
          const own = parseColor(style.backgroundColor);
          const fill = own && own.a > 0.5 ? own : background;
          const ink = parseColor(style.color) || { r: 0, g: 0, b: 0 };
          const border = parseColor(style.borderTopColor);
          const outlined =
            parseFloat(style.borderTopWidth) >= 1 &&
            style.borderTopStyle !== "none" &&
            border &&
            border.a > 0.5 &&
            contrast(border, background) >= 1.5;
          return {
            kind,
            text: text.replace(/\s+/g, " ").trim().slice(0, 48),
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            fillContrast: contrast(fill, background),
            textContrast: contrast(ink, fill),
            outlined: Boolean(outlined)
          };
        })
        .filter(
          /** @param {ConsentButton | null} button @returns {button is ConsentButton} */
          (button) => Boolean(button)
        )
    : [];
  if (buttons.some((button) => button.kind === "reject")) {
    /** @description A reject button exists only when a banner was found. */
    const found = /** @type {HTMLElement} */ (banner);
    const elements = [...buttonsIn(found), ...(found.shadowRoot ? buttonsIn(found.shadowRoot) : [])];
    const sized = elements
      .filter(({ text }) => classify(text) === "reject")
      .sort((a, b) => {
        /** @param {{ element: HTMLElement }} item */
        const area = (item) => item.element.getBoundingClientRect().width * item.element.getBoundingClientRect().height;
        return area(b) - area(a);
      })[0];
    if (sized) pageGlobals.__sfkReject = sized.element;
  }
  const cookies = document.cookie
    .split(";")
    .map((part) => part.split("=")[0].trim())
    .filter(Boolean);
  /** @type {string[]} */
  let storage = [];
  try {
    storage = Object.keys(localStorage).slice(0, 200);
  } catch {
    storage = [];
  }
  const links = all(document, "a, button")
    .map((element) => (element.innerText || element.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim())
    .filter((text) => text && text.length < 80);
  const optOutLink = links.find((text) => new RegExp(optOutPattern, "i").test(text)) || "";
  const bodyText = (document.body?.innerText || "").slice(0, 30_000);
  const gpcConfirmation = (bodyText.match(new RegExp(gpcPattern, "i")) || [""])[0];
  const adTags =
    Boolean(document.querySelector("ins.adsbygoogle")) ||
    [.../** @type {NodeListOf<HTMLScriptElement>} */ (document.querySelectorAll("script[src]"))].some((node) =>
      new RegExp(adPath).test(node.src)
    ) ||
    Boolean(pageGlobals.googletag?.apiReady) ||
    Array.isArray(pageGlobals.adsbygoogle);
  /** @type {Promise<TcfResult>} */
  const tcf = new Promise((resolve) => {
    const api = pageGlobals.__tcfapi;
    if (typeof api !== "function") return resolve({ present: false });
    const timer = setTimeout(() => resolve({ present: true, responded: false }), tcfTimeoutMs);
    try {
      api("ping", 2, (ping) => {
        /** @param {TcfData} [data] */
        const done = (data = {}) => {
          clearTimeout(timer);
          resolve({
            present: true,
            responded: true,
            cmpId: Number(ping?.cmpId || data.cmpId || 0),
            cmpLoaded: Boolean(ping?.cmpLoaded),
            tcfPolicyVersion: Number(ping?.tcfPolicyVersion || data.tcfPolicyVersion || 0),
            gdprApplies: ping?.gdprApplies ?? data.gdprApplies ?? null
          });
        };
        if (ping?.tcfPolicyVersion) return done();
        try {
          api("getTCData", 2, (data) => done(data || {}));
        } catch {
          done();
        }
      });
    } catch {
      clearTimeout(timer);
      resolve({ present: true, responded: false });
    }
  });
  return tcf.then((tcfResult) => ({
    banner: { found: Boolean(banner) && buttons.length > 0, buttons },
    cookies,
    storage,
    optOutLink,
    gpcConfirmation,
    adTags,
    tcf: tcfResult,
    gpcSignal: pageGlobals.navigator?.globalPrivacyControl === true
  }));
}

/** @description Clicks the reject button snapshotPage stored, and says whether there was one. Like snapshotPage, it runs in the page. */
export function clickStoredReject() {
  const target = /** @type {typeof globalThis & { __sfkReject?: HTMLElement }} */ (globalThis).__sfkReject;
  if (!target) return false;
  target.click();
  return true;
}
