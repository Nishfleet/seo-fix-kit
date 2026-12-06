export function registerAppWorker() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return Promise.resolve(null);
  return navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => null);
}

const isAppleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent || "");
const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || /** @type {any} */ (navigator).standalone === true;

export function pushSupport() {
  if (typeof window === "undefined") return "unsupported";
  if (isAppleMobile() && !isStandalone()) return "install";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window))
    return "unsupported";
  if (Notification.permission === "denied") return "denied";
  return "ready";
}

function keyBytes(value) {
  const text = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(text + "=".repeat((4 - (text.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export async function currentPushSubscription() {
  const registration = await registerAppWorker();
  return registration ? registration.pushManager.getSubscription() : null;
}

export async function subscribeToPush(publicKey) {
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    throw new Error("Notifications weren’t allowed. Allow them for this site and try again.");
  await registerAppWorker();
  const registration = await navigator.serviceWorker.ready;
  const existing = await registration.pushManager.getSubscription();
  if (existing) return existing;
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
}

export function deviceLabel() {
  const agent = navigator.userAgent || "";
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Firefox\//.test(agent)
      ? "Firefox"
      : /Chrome\//.test(agent)
        ? "Chrome"
        : /Safari\//.test(agent)
          ? "Safari"
          : "Browser";
  const system = /iPhone/.test(agent)
    ? "iPhone"
    : /iPad/.test(agent)
      ? "iPad"
      : /Android/.test(agent)
        ? "Android"
        : /Mac OS X/.test(agent)
          ? "Mac"
          : /Windows/.test(agent)
            ? "Windows"
            : "Linux";
  return `${browser} on ${system}`;
}
