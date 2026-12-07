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

export function askMarket(country) {
  const code = String(country || "").toUpperCase();
  const market = KEYWORD_MARKETS[code];
  return market
    ? { country: code, languageCode: LANGUAGE_CODES[market.language] || "en", locationCode: market.googleGeo }
    : null;
}

export const sameMarket = (market, current) => !market || !current || market === current;

export function currentMarketRuns(runs = []) {
  const current = runs.find((run) => run?.status === "done" && run.summary)?.summary?.market || "";
  return runs.filter((run) => sameMarket(run?.summary?.market || "", current));
}
