// upstream: https://www.indexnow.org/documentation — the key file must be publicly fetchable at the host root and the .well-known alias.
export const INDEX_NOW_KEY = "3219d564f9f914772e178f33ae543e60";

export const INDEX_NOW_ENDPOINTS = ["https://api.indexnow.org/indexnow", "https://www.bing.com/indexnow"];

export const INDEX_NOW_HOST = "seofixkit.com";

export function indexNowKeyFilePaths() {
  return [`/${INDEX_NOW_KEY}.txt`, `/.well-known/${INDEX_NOW_KEY}.txt`];
}

export function indexNowKeyFileBody() {
  return `${INDEX_NOW_KEY}\n`;
}

/** @param {Iterable<string>} urls */
export function buildIndexNowPayload(urls) {
  return {
    host: INDEX_NOW_HOST,
    key: INDEX_NOW_KEY,
    keyLocation: `https://${INDEX_NOW_HOST}/${INDEX_NOW_KEY}.txt`,
    urlList: [...urls]
  };
}

export const INDEX_NOW_SITE_ENDPOINT = "https://api.indexnow.org/indexnow";
export const INDEX_NOW_MAX_URLS = 10_000;
export const INDEX_NOW_KEY_ISSUE = "suggest-indexnow";

/** @param {string} origin @param {string} key */
export const siteIndexNowKeyUrl = (origin, key) => new URL(`/${key}.txt`, origin).href;

/** @param {string} origin @param {string} key @param {string[]} [urls] */
export function siteIndexNowPayload(origin, key, urls = []) {
  const host = new URL(origin).host;
  const urlList = [...new Set(urls)]
    .filter((url) => {
      try {
        const parsed = new URL(url);
        return parsed.host === host && parsed.pathname !== "/robots.txt";
      } catch {
        return false;
      }
    })
    .slice(0, INDEX_NOW_MAX_URLS);
  return { host, key, keyLocation: siteIndexNowKeyUrl(origin, key), urlList };
}

/** @param {unknown} body @param {string} key */
export function indexNowKeyMatches(body, key) {
  return String(body ?? "").trim() === key;
}
