/** @type {Record<string, Function>} */
let checks;

export const loadChecks = () => import("./live.js").then((loaded) => (checks = loaded));
export const loadRedirects = () => import("./redirects.js").then((loaded) => (checks = loaded));

/** @param {string} name */
const check =
  (name) =>
  (/** @type {unknown[]} */ ...input) =>
    checks[name](...input);

export const aiCrawlerCheck = check("aiCrawlerCheck");
export const headerCheck = check("headerCheck");
export const indexabilityCheck = check("indexabilityCheck");
export const redirects = check("redirects");
export const redirectCheck = check("redirectCheck");
export const structuredDataCheck = check("structuredDataCheck");
export const vitalsCheck = check("vitalsCheck");
