import { KEYWORD_MARKETS } from "./keyword-volume.js";

/** @type {Readonly<Record<string, string>>} */
const LANGUAGE_CODES = Object.freeze({
  English: "en",
  German: "de",
  French: "fr",
  Spanish: "es",
  Italian: "it",
  Dutch: "nl",
  Portuguese: "pt",
  Swedish: "sv",
  Danish: "da",
  Norwegian: "no",
  Finnish: "fi"
});

/** @param {unknown} country */
export function askMarket(country) {
  const code = String(country || "").toUpperCase();
  const market = /** @type {Readonly<Record<string, { language: string, googleGeo: number } | undefined>>} */ (
    KEYWORD_MARKETS
  )[code];
  return market
    ? { country: code, languageCode: LANGUAGE_CODES[market.language] || "en", locationCode: market.googleGeo }
    : null;
}

/** @param {string | null | undefined} market
 * @param {string | null | undefined} current */
export const sameMarket = (market, current) => !market || !current || market === current;

/** @template {{ status?: string, summary?: { market?: string } | null } | null | undefined} T
 * @param {T[]} [runs]
 * @returns {T[]} */
export function currentMarketRuns(runs = []) {
  const current = runs.find((run) => run?.status === "done" && run.summary)?.summary?.market || "";
  return runs.filter((run) => sameMarket(run?.summary?.market || "", current));
}
