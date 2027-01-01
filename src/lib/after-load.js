import { OWN_SITE_RUM } from "../../shared/real-visitors.js";

const CF_BEACON = "https://static.cloudflareinsights.com/beacon.min.js";
const CF_BEACON_TOKEN = "4692ceed980d464dbccab65e016a6b7e";

export function extraScripts(hostname, hasBeacon, pathname = "") {
  /** @type {{ src: string, data: Record<string, string> }[]} */
  const scripts = [
    { src: "/scroll-boxes.js", data: {} },
    { src: "/chat.js", data: {} },
    { src: "/rum.js", data: { key: OWN_SITE_RUM.key } }
  ].filter(({ src }) => src !== "/chat.js" || !pathname.startsWith("/beta/brief/"));
  if (hostname === OWN_SITE_RUM.host && !hasBeacon) {
    scripts.push({ src: CF_BEACON, data: { cfBeacon: JSON.stringify({ token: CF_BEACON_TOKEN, spa: true }) } });
  }
  return scripts;
}

export function loadExtrasAfterLoad() {
  const run = () => {
    const hasBeacon = Boolean(document.querySelector("script[data-cf-beacon]"));
    for (const { src, data } of extraScripts(window.location.hostname, hasBeacon, window.location.pathname)) {
      const script = document.createElement("script");
      script.src = src;
      Object.assign(script.dataset, data);
      document.body.append(script);
    }
  };
  const idle = () =>
    window.requestIdleCallback ? window.requestIdleCallback(run, { timeout: 3000 }) : setTimeout(run, 1);
  if (document.readyState === "complete") idle();
  else window.addEventListener("load", idle, { once: true });
}
