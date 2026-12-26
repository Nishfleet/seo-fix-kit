/** @description User agents of link unfurlers, chat previews, mail link scanners and search crawlers. They fetch a link the moment it is pasted or delivered, so a hit from one of them is not "the client opened it". */
const ROBOT_AGENT =
  /\bbot\b|[a-z]bot\/|crawler|spider|slurp|preview|scanner|facebookexternalhit|facebot|embedly|whatsapp|telegram|skypeuripreview|microsoftpreview|ms office|outlook|safelinks|mimecast|proofpoint|barracuda|forcepoint|symantec|trendmicro|ironport|google-safety|googleimageproxy|yahoomailproxy|headlesschrome|phantomjs|curl\/|wget\/|python-requests|python-urllib|go-http-client|okhttp|node-fetch|axios\/|undici|java\//i;

/** @description Request headers browsers send when they fetch a page ahead of a click (link prefetch, prerender, speculation rules). The page may never be shown. */
function prefetched(/** @type {Headers} */ headers) {
  const purpose = `${headers.get("sec-purpose") || ""} ${headers.get("purpose") || ""} ${headers.get("x-purpose") || ""} ${headers.get("x-moz") || ""}`;
  return /prefetch|prerender|preview/i.test(purpose);
}

/** @description True only when the request looks like a person opening the page in a browser: a GET (not HEAD), not a prefetch, and from a user agent that is not a known preview bot or mail scanner. */
export function isRealView(/** @type {Request} */ request) {
  if (String(request.method || "GET").toUpperCase() !== "GET") return false;
  if (prefetched(request.headers)) return false;
  const agent = String(request.headers.get("user-agent") || "").trim();
  if (!agent || !/^Mozilla\//.test(agent)) return false;
  return !ROBOT_AGENT.test(agent);
}
