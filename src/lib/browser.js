import { FUNNEL_KEY } from "./constants.js";

export function reportIdFromPath(pathname = window.location.pathname) {
  const match = pathname.match(/^\/beta\/reports\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : "";
}

export async function copyText(value) {
  if (!value || !navigator.clipboard) return false;
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

const FIRST_TOUCH_KEY = "seofixkit_first_touch";
const UTM_KEYS = ["source", "medium", "campaign", "term", "content"];

export function captureFirstTouch(location = window.location, referrer = document.referrer) {
  try {
    if (window.sessionStorage.getItem(FIRST_TOUCH_KEY)) return;
    const params = new URLSearchParams(location.search);
    const utm = Object.fromEntries(UTM_KEYS.map((key) => [key, params.get(`utm_${key}`) || ""]));
    const ref = params.get("ref") || "";
    let firstReferrer = "";
    try {
      const url = new URL(referrer);
      if (url.host !== location.host) firstReferrer = url.origin + url.pathname;
    } catch {
      firstReferrer = "";
    }
    if (!ref && !firstReferrer && !Object.values(utm).some(Boolean)) return;
    window.sessionStorage.setItem(
      FIRST_TOUCH_KEY,
      JSON.stringify({ utm, ref, firstReferrer, landingPath: `${location.pathname}${location.search}` })
    );
  } catch {
    return;
  }
}

function storedFirstTouch() {
  try {
    return JSON.parse(window.sessionStorage.getItem(FIRST_TOUCH_KEY) || "null");
  } catch {
    return null;
  }
}

export function pageStartedAt() {
  const sinceStart = typeof performance === "undefined" ? 0 : performance.now();
  return Date.now() - Math.round(sinceStart);
}

export function trackingPayload(formStartedAt) {
  const params = new URLSearchParams(window.location.search);
  const first = storedFirstTouch();
  return {
    landingPath: first?.landingPath || `${window.location.pathname}${window.location.search}` || "/",
    timeToSubmitMs: Date.now() - formStartedAt,
    ref: first?.ref || params.get("ref") || "",
    firstReferrer: first?.firstReferrer || "",
    utm: first?.utm || Object.fromEntries(UTM_KEYS.map((key) => [key, params.get(`utm_${key}`) || ""]))
  };
}

export function readOrCreateFunnelKey() {
  try {
    const existing = window.sessionStorage.getItem(FUNNEL_KEY);
    if (existing) return existing;
    const bytes = new Uint8Array(8);
    window.crypto.getRandomValues(bytes);
    const key = "fk_" + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    window.sessionStorage.setItem(FUNNEL_KEY, key);
    return key;
  } catch {
    return "";
  }
}

export function sendAccessBeacon(step, { funnelKey = "", source = "", landingPath = "", timeOnPageMs = null } = {}) {
  try {
    if (!navigator.sendBeacon && !window.fetch) return;
    const body = JSON.stringify({ step, funnelKey, source, landingPath, timeOnPageMs });
    const blob = new Blob([body], { type: "application/json" });
    const beacon = navigator.sendBeacon ? navigator.sendBeacon("/api/access/track", blob) : false;
    if (!beacon) {
      window
        .fetch("/api/access/track", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body,
          keepalive: true
        })
        .catch(() => {});
    }
  } catch (error) {
    console.warn("Access beacon failed", error);
  }
}
