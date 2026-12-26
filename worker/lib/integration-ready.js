import { googleConfigured, sealingConfigured } from "./google-config.js";
import { secretBoxConfigured } from "./secret-box.js";

const on = (/** @type {unknown} */ value) => Boolean(value);

/** @param {Env | Record<string, any>} [bindings] the Worker env, or a partial one; `any` because callers pass vendor-shaped settings @returns {Set<string>} */
export function readyIntegrations(bindings = {}) {
  const env = /** @type {import("./outreach-mail.js").MailEnv} */ (bindings);
  const sealed = sealingConfigured(env);
  const fixBox = secretBoxConfigured(env);
  const google = googleConfigured(env);
  const microsoftMail =
    (env.MAIL_MICROSOFT_CLIENT_ID || env.MICROSOFT_ADS_CLIENT_ID) &&
    (env.MAIL_MICROSOFT_CLIENT_SECRET || env.MICROSOFT_ADS_CLIENT_SECRET);
  const ready = {
    google,
    "google-ads": google && String(env.GOOGLE_ADS_ENABLED || "").toLowerCase() === "true",
    "microsoft-ads":
      sealed && on(env.MICROSOFT_ADS_CLIENT_ID && env.MICROSOFT_ADS_CLIENT_SECRET && env.MICROSOFT_ADS_DEVELOPER_TOKEN),
    bing: sealed,
    github: on(
      env.GITHUB_APP_SLUG && env.GITHUB_APP_CLIENT_ID && env.GITHUB_APP_CLIENT_SECRET && env.GITHUB_APP_PRIVATE_KEY
    ),
    wordpress: fixBox,
    shopify: fixBox && on(env.SHOPIFY_API_KEY && env.SHOPIFY_API_SECRET),
    webflow:
      fixBox &&
      on(
        (env.WEBFLOW_CLIENT_ID && env.WEBFLOW_CLIENT_SECRET) ||
          (env.WEBFLOW_EU_CLIENT_ID && env.WEBFLOW_EU_CLIENT_SECRET)
      ),
    mail: google || (sealed && on(microsoftMail))
  };
  return new Set(Object.keys(ready).filter((key) => ready[/** @type {keyof typeof ready} */ (key)]));
}

const CMS_FIXES = [
  ["wordpress", "WordPress"],
  ["shopify", "Shopify"],
  ["webflow", "Webflow"]
];

const joinNames = (/** @type {string[]} */ names, /** @type {string} */ word) =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ${word} ${names.at(-1)}`;

/** @param {Env | Record<string, any>} [env] `any` as in readyIntegrations @returns {string[]} the CMSs whose one-click fixes are switched on */
export function liveCmsNames(env = {}) {
  const ready = readyIntegrations(env);
  return CMS_FIXES.filter(([key]) => ready.has(key)).map(([, name]) => name);
}

const NAMED_LISTS = [
  "Shopify, Wix, Webflow, Sanity, Magento and headless CMSs",
  "GitHub, GitLab, Shopify, WordPress, Webflow, Wix, BigCommerce, Magento, Ghost, Contentful, Sanity, Storyblok and Strapi",
  "Google, Bing, GitHub, Shopify, WordPress and Webflow",
  "WordPress, Shopify, Webflow, Ghost, Contentful, Sanity, Wix, HubSpot and others"
];

const APOS = "(?:'|&#39;|\u2019)";

/** @type {[RegExp | string, string][]} */
const SHOPIFY_ONLY = [
  [/It works with WordPress, the edge worker and Shopify\./g, "It works with WordPress and the edge worker."],
  ["WordPress, Shopify (as a URL redirect), HubSpot", "WordPress, HubSpot"],
  [
    new RegExp(
      ` ?On Shopify, if the panel asks, approve SEO Fix Kit${APOS}s updated permissions in your Shopify admin and reconnect once(?:, so the key file can be added)?\\.`,
      "g"
    ),
    ""
  ],
  [
    new RegExp(
      ` ?If the old site${APOS}s Shopify store is connected for fixes, you can add the Sure and Likely redirects to it in one click\\.`,
      "g"
    ),
    ""
  ]
];

const withoutNames = (/** @type {string} */ list, /** @type {string[]} */ off) => {
  const [head, tail] = list.split(" and ");
  const kept = [...head.split(", "), tail].filter((name) => !off.includes(name));
  return joinNames(kept, "and");
};

/** @param {string} text @param {Env | Record<string, any>} [env] `any` as in readyIntegrations */
export function withLiveCmsClaims(text, env = {}) {
  const names = liveCmsNames(env);
  if (!names.length || names.length === CMS_FIXES.length) return text;
  const off = CMS_FIXES.map(([, name]) => name).filter((name) => !names.includes(name));
  let out = text
    .replaceAll("WordPress, Shopify or Webflow", joinNames(names, "or"))
    .replaceAll("WordPress, Shopify and Webflow", joinNames(names, "and"))
    .replaceAll("(WordPress, Shopify, Webflow)", `(${names.join(", ")})`)
    .replaceAll(
      "(Google, Bing, GitHub, Shopify, WordPress, Webflow)",
      `(${["Google", "Bing", "GitHub", ...names].join(", ")})`
    );
  for (const list of NAMED_LISTS) out = out.replaceAll(list, withoutNames(list, off));
  if (off.includes("Shopify")) for (const [from, to] of SHOPIFY_ONLY) out = out.replaceAll(from, to);
  return out;
}
