import { EXTRA_ENGINES } from "./rank-engines.js";
import { placeCodeOfMarket } from "./rank-places.js";

/** @param {unknown} value */
export function splitRankMarket(value) {
  const [market, ...suffixes] = String(value || "").split(":");
  return {
    market,
    device: suffixes.includes("mobile") ? "mobile" : "desktop",
    engine: suffixes.find((suffix) => EXTRA_ENGINES.includes(suffix)) || "google",
    placeCode: placeCodeOfMarket(value)
  };
}

/** @param {number | string | null | undefined} code
 * @param {{ get: (code: number | string) => string | undefined }} [names] */
export const placeName = (code, names = new Map()) => (code ? names.get(code) || `Place ${code}` : "Whole country");
