import { KEYWORD_MARKETS } from "./keyword-volume.js";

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
  const market =
    KEYWORD_MARKETS[/** @type {keyof typeof KEYWORD_MARKETS} @description an unknown code gives no market */ (code)];
  return market
    ? {
        country: code,
        languageCode:
          LANGUAGE_CODES[
            /** @type {keyof typeof LANGUAGE_CODES} @description an unlisted language falls back to English */ (
              market.language
            )
          ] || "en",
        locationCode: market.googleGeo
      }
    : null;
}

/** @param {string} [market]
 * @param {string} [current] */
export const sameMarket = (market, current) => !market || !current || market === current;

/** @typedef {{ status?: string, summary?: { market?: string } | null } | null | undefined} MarketRun */

/** @template R
 * @param {R[]} [runs]
 * @returns {R[]} */
export function currentMarketRuns(runs = []) {
  const list = /** @type {MarketRun[]} @description the fields read here */ (runs);
  const current = list.find((run) => run?.status === "done" && run.summary)?.summary?.market || "";
  return runs.filter((_, index) => sameMarket(list[index]?.summary?.market || "", current));
}
