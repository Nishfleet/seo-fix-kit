export const ISO_LANGUAGES = new Set(
  "aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik in io is it iu iw ja ji jv jw ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mo mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg sh si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu".split(
    " "
  )
);

export const ISO_REGIONS = new Set(
  "ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug um us uy uz va vc ve vg vi vn vu wf ws ye yt za zm zw".split(
    " "
  )
);

/** @param {string} code
 * @returns {string}
 */
export function isoSlip(code) {
  const parts = code.split("-");
  const [language] = parts;
  if (language.length === 2 && !ISO_LANGUAGES.has(language)) return `"${language}" isn't an ISO 639-1 language code`;
  const region = parts.slice(1).find((part) => part.length !== 4);
  if (!region || /^\d{3}$/.test(region)) return "";
  if (/^[a-z]{3}$/.test(region))
    return `"${region}" is a three-letter region; Google needs the two-letter ISO 3166-1 code`;
  if (/^[a-z]{2}$/.test(region) && !ISO_REGIONS.has(region)) return `"${region}" isn't an ISO 3166-1 country code`;
  return "";
}

/** @type {Record<string, string>} */
const HREFLANG_MIXUPS = {
  jp: "ja",
  cn: "zh",
  kr: "ko",
  dk: "da",
  gr: "el",
  cz: "cs",
  ua: "uk",
  rs: "sr",
  vn: "vi",
  il: "he"
};
/** @type {Record<string, string>} */
const HREFLANG_REGION_MIXUPS = { uk: "gb", eu: "", ww: "", en: "" };

/** @param {string} code
 * @returns {string}
 */
export function hreflangSlip(code) {
  const [language, region] = code.split("-");
  if (HREFLANG_MIXUPS[language])
    return `"${language}" is a country code; the language code is "${HREFLANG_MIXUPS[language]}"`;
  if (region && region.length === 2 && region in HREFLANG_REGION_MIXUPS)
    return HREFLANG_REGION_MIXUPS[region]
      ? `"${region}" isn't a country code; use "${language}-${HREFLANG_REGION_MIXUPS[region]}"`
      : `"${region}" isn't a country, so Google ignores it; use the language alone ("${language}")`;
  return isoSlip(code);
}

const VALID_HREFLANG = /^(x-default|[a-z]{2,3}(-[a-z0-9]{2,8})*)$/;

/** @param {unknown} value
 * @returns {string}
 */
export function hreflangCodeProblem(value) {
  const code = String(value || "").toLowerCase();
  if (!code) return "missing";
  if (code === "x-default") return "";
  if (!VALID_HREFLANG.test(code)) return "not a language code";
  return hreflangSlip(code);
}
