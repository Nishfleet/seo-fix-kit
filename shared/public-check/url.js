const INVALID_URL = "Enter a valid public website URL.";

/** @param {unknown} value */
export function publicUrlError(value) {
  const trimmed = String(value || "").trim();
  if (!trimmed) return INVALID_URL;
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return INVALID_URL;
  }
  if (!["http:", "https:"].includes(parsed.protocol)) return INVALID_URL;
  const host = parsed.hostname.toLowerCase();
  if (!host.includes(".") && !host.includes(":")) return INVALID_URL;
  return "";
}
