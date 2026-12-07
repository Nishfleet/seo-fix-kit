import { KEYWORD_MARKETS } from "../../shared/keyword-volume.js";

const COUNTRY_NAMES = new Intl.DisplayNames(["en"], { type: "region" });

export const countryName = (code) => COUNTRY_NAMES.of(code) || code;

export const COUNTRY_OPTIONS = Object.keys(KEYWORD_MARKETS)
  .map((code) => [code, countryName(code)])
  .sort((a, b) => a[1].localeCompare(b[1]));
