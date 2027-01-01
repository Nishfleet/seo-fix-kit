import { isLocalBusinessType } from "./local-business-types.js";
import { stripRawTextBlocks } from "./html.js";
import { pathOnly as pathOf } from "./url.js";
import { forCount } from "./for-count.js";

const PRICING_SEGMENT =
  /^(pricing|plans|prices|price|plans-and-pricing|plans-pricing|pricing-plans|tarifs|preise|precios|prezzi|prijzen)$/i;
const HOME_PATH = /^\/(?:index\.html?|home|[a-z]{2}(?:-[a-z]{2})?)?\/?$/i;
const SHOWN = 4;
const MAX_TEXT = 60000;
const NEAR = 1500;
const DATE_WINDOW = 160;
const FORM_FIELDS = 6;
const MANY_CTAS = 3;
const FTC_DARK_PATTERNS = "https://www.ftc.gov/reports/bringing-dark-patterns-light";

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH =
  "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
/** @type {{ re: RegExp, parse: (m: RegExpMatchArray) => [number | null, number, number] }[]} */
const DATE_PATTERNS = [
  { re: /\b(20\d\d)-(\d\d)-(\d\d)\b/gi, parse: (m) => [Number(m[1]), Number(m[2]) - 1, Number(m[3])] },
  {
    re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH},?\\s+(20\\d\\d)\\b`, "gi"),
    parse: (m) => [Number(m[3]), monthIndex(m[2]), Number(m[1])]
  },
  {
    re: new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, "gi"),
    parse: (m) => [Number(m[3]), monthIndex(m[1]), Number(m[2])]
  },
  {
    re: new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MONTH}\\b(?!,?\\s+20\\d\\d)`, "gi"),
    parse: (m) => [null, monthIndex(m[2]), Number(m[1])]
  },
  {
    re: new RegExp(`\\b${MONTH}\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!,?\\s+20\\d\\d)`, "gi"),
    parse: (m) => [null, monthIndex(m[1]), Number(m[2])]
  }
];

const CTA_SKIP =
  /^(menu|open menu|close|toggle.*|×|x|search|skip.*|accept.*|reject.*|dismiss|play|pause|next|previous|prev|back|more|show more|read more|log ?in|sign ?in|copy|share)$/i;
const PROOF_MARKUP =
  /<blockquote\b|<[a-z][^>]*\b(?:class|id)=["'][^"']*(?:testimonial|review|customer|client|logos|trusted|social-proof|case-stud|quote)[^"']*["']/i;
const PROOF_TEXT =
  /\b(trusted by|loved by|used by|what (our )?(customers|clients|users) say|testimonials?|case stud(y|ies)|customer stor(y|ies)|rated \d(\.\d)? ?(\/|out of) ?5|\d(\.\d)? ?(\/|out of) ?5 (stars?|rating|on)|(?<!(up to|per|max(imum)?|limit of|for) )(\d{1,3}(,\d{3})+|\d{3,}|\d+(\.\d)?k|\d+\+) (happy |paying |active )?(customers|clients|users|teams|businesses|companies|stores|agencies|reviews|ratings)\b)/i;
const RISK_REVERSAL =
  /\b(money[- ]back|refunds?|refundable|guarantee[ds]?|cancel (any ?time|at any time|whenever)|no (long[- ]term )?(contracts?|commitments?|lock[- ]in)|free trial|try (it )?(for )?free|no (credit )?card (needed|required)|risk[- ]free|pause any ?time|downgrade any ?time|pay nothing (until|today|up ?front))\b/i;
const PRICE = /(?:[$€£¥₹]\s?\d[\d,]*(?:\.\d\d)?|\b\d[\d,]*(?:[.,]\d\d)?\s?(?:usd|eur|gbp|aud|cad|inr|€|£)\b)/gi;
const PERIOD =
  /^.{0,40}?(\/\s?(mo|month|yr|year|user|seat|site)\b|per (month|year|user|seat|site|report|page|audit)|a (month|year)|monthly|annually|yearly|one[- ]time|once\b|lifetime|billed|each|forever)/i;
const HIDDEN_PRICE =
  /\b(contact (us|sales) for (pricing|a quote|prices)|request (a )?(quote|pricing)|call for (pricing|price)|get (a )?(custom )?quote|pricing on request)\b/i;
const RECOMMENDED =
  /\b(most popular|recommended|best value|popular choice|best for most|our pick|most chosen|best seller)\b/i;
const RECOMMENDED_MARKUP =
  /<[a-z][^>]*\bclass=["'][^"']*(?:featured|popular|recommended|highlight(?:ed)?|best-value)[^"']*["']/i;
const FAQ_HEADING = /\b(faq|frequently asked|common questions|questions)\b/i;
const TRIAL = /\bfree trial|\btrial (period|days?)|\b\d+[- ]day trial|\btry (it )?(for )?free\b/i;
const CARD_STATED =
  /\b(no (credit |debit )?card|without a (credit )?card|card (is )?(not )?required|credit card required|requires a (credit )?card|card needed|enter (your )?card)/i;
const AFTER_TRIAL =
  /\b(after (the|your) (free )?trial|when (the|your) trial ends|trial ends|then [$€£]\s?\d|renews?|billed|cancel (any ?time|before))/i;
const RENEWAL =
  /\b(auto(matically)?[- ]?renew(s|al|ing)?|renews? (automatically|each|every|annually|monthly|yearly)|recurring (charge|billing|payment)s?|billed (monthly|annually|yearly|every)|until (you )?cancel)\b/i;
const FINE_PRINT =
  /<(small|sup)\b[^>]*>[\s\S]*?<\/\1>|<([a-z]+)\b[^>]*\bclass=["'][^"']*(?:fine-?print|disclaimer|legal|footnote|small-print|terms)[^"']*["'][^>]*>[\s\S]*?<\/\2>/gi;
const COUNTDOWN_MARKUP =
  /<[a-z][^>]*\b(?:class|id|data-[a-z-]+)=["'][^"']*(?:count-?down|countdown-timer|offer-timer|sale-timer|deal-timer|time-left|timeleft|offer-ends)[^"']*["'][^>]*>/gi;
const COUNTDOWN_TEXT =
  /\b(ends|expires|closes|left|remaining|starts? (?:going )?up)\s+in\s*:?\s*\d{1,2}\s*(:|h\b|hrs?\b|hours?\b|d\b|days?\b|m\b|min)|\b\d{1,2}\s*:\s*\d{2}\s*:\s*\d{2}\b(?=[^.]{0,40}\b(left|remaining)\b)|\b(offer|deal|sale|discount|price)\b[^.]{0,30}\b(ends|expires) in\b/gi;
const RESET_SCRIPT =
  /(localStorage|sessionStorage|document\.cookie)[\s\S]{0,400}(countdown|timer|deadline|expir|offer)|(countdown|timer|deadline|expir|offer)[\s\S]{0,400}(localStorage|sessionStorage|document\.cookie)|(Date\.now\(\)|new Date\(\)\.getTime\(\))\s*\+\s*(?:\(?\s*\d)|data-(?:evergreen|duration|minutes|reset)=|evergreen[-_ ]?(timer|countdown)/i;
const FIXED_TARGET_ATTR =
  /\bdata-(?:date|deadline|end|ends|end-date|until|target|expires|countdown)=["']([^"']{6,40})["']|\bdatetime=["']([^"']{6,40})["']/gi;
const COUNTDOWN_WINDOW = 600;

/** @description The deadline attributes that belong to a countdown: on its own tag or within a short stretch after it, so a blog post's <time datetime> elsewhere on the page isn't read as the countdown's end.
 * @param {string} raw The page markup.
 * @returns {RegExpMatchArray[]} */
function countdownTargetAttributes(raw) {
  /** @type {RegExpMatchArray[]} */
  const found = [];
  const shown = withoutDialogs(raw);
  for (const tag of shown.matchAll(COUNTDOWN_MARKUP))
    found.push(...shown.slice(tag.index, tag.index + tag[0].length + COUNTDOWN_WINDOW).matchAll(FIXED_TARGET_ATTR));
  return found;
}
/** @description Markup with <dialog> elements blanked out: a countdown in a dialog that isn't open (such as "closing in 5" after a form is sent) isn't a deadline shown to buyers.
 * @param {string} markup
 * @returns {string} */
function withoutDialogs(markup) {
  return markup.replace(/<dialog\b(?![^>]*\sopen\b)[\s\S]*?<\/dialog\s*>/gi, " ");
}
const SCRIPT_DATE =
  /new Date\(\s*["'`](20\d\d-\d\d-\d\d[^"'`]*)["'`]\s*\)|Date\.UTC\(\s*(20\d\d)\s*,\s*(\d{1,2})\s*,\s*(\d{1,2})/g;
const OFFER_END =
  /\b(offer|sale|deal|discount|promo(tion)?|coupon|early[- ]bird|price|pricing)\b[^.]{0,40}?\b(ends|ended|expires|valid (until|through|till)|available until|until)\b/gi;
const URGENCY =
  /\b(limited[- ]time (offer|only|deal|discount|pricing|price|sale|bonus)|for a limited time( only)?|offer ends soon|ends soon|sale ends (soon|today|tonight)|today only|ends (today|tonight)|last chance|hurry( up)?|act now|don'?t miss out|before it'?s too late|prices? (will )?(go(es)? up|rises?|increases?) soon|while (stocks?|supplies|spots?) last)\b/gi;
const SCARCITY =
  /\bonly \d+ (left|remaining|spots?|seats?|places?|licen[cs]es?|copies|units|slots?)( left| remaining)?\b|\b\d+ (people|others|users|visitors|shoppers) (are )?(viewing|looking at|watching|browsing) (this|right now|now)\b|\b\d+ (people|others|customers|users) (just )?(bought|purchased|signed up|joined|booked) (this )?in the (last|past) \d+ (minutes?|hours?)\b/gi;
const ADDON =
  /\badd\b|\+\s*[$€£]|[$€£]\s?\d|insurance|protection|warranty|priority (support|processing|shipping)|upgrade|donat|\btip\b|newsletter|marketing|promotional|special offers|partners|third[- ]part|subscribe|auto[- ]?renew|recurring|extended/i;
const CONFIRMSHAME =
  /^no,?\s*thanks?[,.!]?\s*i\b|^no,?\s*i\b.*\b(don'?t|do not|hate|prefer|rather|like|want|need|enjoy|love)\b|\bi (don'?t|do not) (want|like|care about|need) (to )?(save|saving|grow|growing|more|better|money|traffic|customers|sales|success|discounts?|deals?|free)|\bi('d| would) rather (pay|miss|lose|stay|keep|not)|\bi hate (saving|money|deals|discounts|free)|\bi prefer (paying|to pay) (full|more)|\bi('m| am) not interested in (saving|growing|making|more|better|success)|\bi('ll| will) pay full price/i;
const GENERIC_H1 =
  /^(welcome( to\b.*)?|home( ?page)?|hello|hi there|about us|the (future|best|ultimate|next generation|smarter way|new way|easiest way) of\b.*|(innovative|smart|powerful|complete|digital|business|tailored|custom) solutions?\b.*|solutions? (for|that)\b.*|your (trusted )?(partner|one-stop)\b.*|we (are|make|build|help)\b.{0,20}|empower(ing)?\b.*|transform(ing)? (your )?(business|future|world)\b.*|redefin(e|ing)\b.*|unleash\b.*|unlock (your )?(potential|growth)\b.*|next[- ]generation\b.*|elevate (your )?(business|brand)\b.*|built for (you|everyone)|grow your business)$/i;

/** @param {string} name */
const monthIndex = (name) => MONTHS.indexOf(String(name).slice(0, 3).toLowerCase());
/** @param {unknown} value */
const clean = (value) =>
  String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&rsquo;|&#8217;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
/** @param {unknown} markup */
const textOf = (markup) =>
  clean(
    String(markup || "")
      .replace(/<\/?(p|div|li|h[1-6]|section|article|tr|td|th|br|dd|dt|blockquote|header|main|figure)\b[^>]*>/gi, " ")
      .replace(/<[^>]*>/g, " ")
  );
/** @param {string} tag @param {string} name */
const attrOf = (tag, name) => {
  const match = String(tag).match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : null;
};
/** @param {string[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, SHOWN).join(", ");
  return unique.length > SHOWN ? `${shown} and ${unique.length - SHOWN} more` : shown;
};
/** @param {string} url */
const labelOf = (url) => (pathOf(url) === "/" ? "home" : pathOf(url));
/** @param {unknown} value @param {number} [size] */
const quote = (value, size = 60) => `"${String(value).slice(0, size)}"`;

/** @param {string} url a page URL
 * @returns {"home" | "pricing" | ""} which buying page this URL is, if any */
export function buyingPageKind(url) {
  const path = pathOf(url);
  if (HOME_PATH.test(path)) return "home";
  const last = path.split("/").filter(Boolean).at(-1) || "";
  return PRICING_SEGMENT.test(last.replace(/\.html?$/i, "")) ? "pricing" : "";
}

/** @param {string} text page text
 * @returns {{ index: number, time: number | null }[]} dates written in the text, with a UTC time when the year is given */
export function datesIn(text) {
  /** @type {{ index: number, time: number | null }[]} */
  const found = [];
  for (const { re, parse } of DATE_PATTERNS) {
    re.lastIndex = 0;
    for (const match of String(text).matchAll(re)) {
      const [year, month, day] = parse(match);
      if (month < 0 || day < 1 || day > 31) continue;
      if (found.some((item) => Math.abs(item.index - match.index) < 4)) continue;
      found.push({ index: match.index, time: year ? Date.UTC(year, month, day, 23, 59, 59) : null });
    }
  }
  return found.sort((a, b) => a.index - b.index);
}

/** @param {string} value */
const parseDate = (value) => {
  const time = Date.parse(String(value || ""));
  if (Number.isFinite(time)) return time;
  const written = datesIn(value)[0];
  return written?.time ?? null;
};

/** @param {ReturnType<typeof datesIn>} dates @param {number} index @param {number} length */
const nearbyDate = (dates, index, length) =>
  dates.find((item) => item.index >= index - DATE_WINDOW && item.index <= index + length + DATE_WINDOW);

/** @param {string} markup */
function ctasIn(markup) {
  /** @type {{ label: string, href: string }[]} */
  const found = [];
  /** @param {string | null} label @param {string | null} href */
  const add = (label, href) => {
    const text = clean(label).slice(0, 80);
    if (text.length < 2 || CTA_SKIP.test(text)) return;
    found.push({ label: text, href: href || "" });
  };
  for (const match of markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/gi)) {
    if (/aria-(expanded|controls|haspopup|pressed)/i.test(match[1])) continue;
    add(textOf(match[2]) || attrOf(match[1], "aria-label"), "");
  }
  for (const match of markup.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const cls = `${attrOf(match[1], "class") || ""} ${attrOf(match[1], "role") || ""}`;
    if (/\b(btn|button|cta)\b|btn-|button-|-btn|-button|cta-|-cta/i.test(cls))
      add(textOf(match[2]), attrOf(match[1], "href"));
  }
  for (const match of markup.matchAll(/<input\b[^>]*>/gi))
    if (/type=["']?submit/i.test(match[0])) add(attrOf(match[0], "value") || "Submit", "");
  const seen = new Set();
  return found.filter((cta) => {
    const key = (cta.href && !cta.href.startsWith("#") ? cta.href : cta.label).toLowerCase().replace(/\/$/, "");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** @param {string} markup */
function checkboxes(markup) {
  /** @type {string[]} */
  const found = [];
  for (const match of markup.matchAll(/<input\b[^>]*>/gi)) {
    const tag = match[0];
    if (!/type=["']?checkbox/i.test(tag) || !/\schecked\b/i.test(tag) || /\sdisabled\b/i.test(tag)) continue;
    const id = attrOf(tag, "id");
    const forLabel = id
      ? markup.match(
          new RegExp(`<label\\b[^>]*for=["']${id.replace(/[^\w-]/g, "")}["'][^>]*>([\\s\\S]*?)<\\/label>`, "i")
        )
      : null;
    const after = markup.slice(match.index + tag.length, match.index + tag.length + 400);
    const label = textOf(forLabel?.[1] || after.split(/<\/label>|<\/(p|div|li)>|<input\b/i)[0]).slice(0, 120);
    if (ADDON.test(label)) found.push(label);
  }
  return found;
}

/** @param {string} markup */
function formsIn(markup) {
  return [...markup.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)]
    .filter((match) => !/role=["']?search/i.test(match[1]) && !/type=["']?search/i.test(match[2]))
    .map(
      (match) =>
        [...match[2].matchAll(/<(input|select|textarea)\b[^>]*>/gi)].filter(
          (field) => !/type=["']?(hidden|submit|button|image|reset|checkbox|radio)\b/i.test(field[0])
        ).length
    )
    .filter((fields) => fields > 0);
}

/** @param {string} html the page HTML, raw or rendered
 * @param {string} url the page URL
 * @param {{ now?: number }} [options] the audit clock
 * @description Reads buying-psychology facts for a landing or pricing page, or null for other pages. */
export function buyingPageFacts(html, url, { now = Date.now() } = {}) {
  const kind = buyingPageKind(url);
  if (!kind || !html) return null;
  const raw = String(html).slice(0, 2_000_000);
  const scripts = [...raw.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)].map((match) => match[1]).join("\n");
  const markup = stripRawTextBlocks(raw);
  const body = markup.match(/<body[\s\S]*?<\/body>/i)?.[0] || markup;
  const content = body.replace(/<(nav|footer)\b[\s\S]*?<\/\1>/gi, " ");
  const text = textOf(content).slice(0, MAX_TEXT);
  const h1Match = content.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const h1 = textOf(h1Match?.[1] || "").slice(0, 160);
  const afterH1 = h1Match ? /** @type {number} */ (h1Match.index) + h1Match[0].length : 0;
  const firstH2 = content.slice(afterH1).search(/<h2\b/i);
  const heroEnd = firstH2 >= 0 ? afterH1 + firstH2 : Math.min(content.length, afterH1 + 6000);
  const hero = content.slice(0, heroEnd);
  const heroCtas = ctasIn(hero);
  const allCtas = ctasIn(content);
  const ctaIndex = heroCtas.length ? text.indexOf(heroCtas[0].label) : -1;

  /** @type {number[]} */
  const proofAt = [];
  for (const match of content.matchAll(new RegExp(PROOF_MARKUP.source, "gi")))
    proofAt.push(textOf(content.slice(0, match.index)).length);
  for (const match of text.matchAll(new RegExp(PROOF_TEXT.source, "gi"))) proofAt.push(match.index);
  const proofSample = text.match(PROOF_TEXT)?.[0] || "";

  const prices = [...text.matchAll(PRICE)].map((match) => ({
    value: match[0].trim(),
    index: match.index,
    period: PERIOD.test(text.slice(match.index + match[0].length, match.index + match[0].length + 60))
  }));
  const riskAt = [...text.matchAll(new RegExp(RISK_REVERSAL.source, "gi"))].map((match) => ({
    index: match.index,
    phrase: match[0]
  }));
  const firstPrice = prices[0]?.index ?? -1;
  const riskNearPrice =
    firstPrice >= 0 && riskAt.some((item) => prices.some((price) => Math.abs(item.index - price.index) <= NEAR));
  const headings = [...content.matchAll(/<h[2-4]\b[^>]*>([\s\S]*?)<\/h[2-4]>/gi)].map((match) => textOf(match[1]));
  const faq =
    headings.some((heading) => FAQ_HEADING.test(heading)) ||
    /"@type"\s*:\s*"FAQPage"/i.test(raw) ||
    (content.match(/<details\b/gi) || []).length >= 2;
  const included = (content.match(/<li\b/gi) || []).length + (content.match(/<td\b/gi) || []).length;

  const dates = datesIn(text);
  const fixedTargets = /** @type {number[]} */ (
    [
      ...countdownTargetAttributes(raw).map((match) => parseDate(match[1] || match[2])),
      ...[...scripts.matchAll(SCRIPT_DATE)].map((match) =>
        match[1] ? parseDate(match[1]) : Date.UTC(Number(match[2]), Number(match[3]), Number(match[4]))
      )
    ].filter((time) => Number.isFinite(time))
  );
  const countdownMarkup = [...withoutDialogs(markup).matchAll(COUNTDOWN_MARKUP)].length;
  const countdownText = [...text.matchAll(COUNTDOWN_TEXT)];
  const countdown = countdownMarkup > 0 || countdownText.length > 0;
  const resets = RESET_SCRIPT.test(scripts) || RESET_SCRIPT.test(markup);
  const textDeadline = countdownText.map((match) => nearbyDate(dates, match.index, match[0].length)).find(Boolean);
  const deadline = fixedTargets.length ? Math.max(...fixedTargets) : (textDeadline?.time ?? null);
  /** @type {{ kind: string, sample: string, reason?: string }[]} */
  const darkPatterns = [];
  if (countdown) {
    const sample = countdownText[0]?.[0] || "a countdown timer";
    if (resets || (!fixedTargets.length && !textDeadline))
      darkPatterns.push({ kind: "countdown", sample, reason: resets ? "resets" : "no-date" });
    else if (deadline !== null && deadline < now) darkPatterns.push({ kind: "expired", sample });
  }
  /** @type {string[]} */
  const datedDeadlines = [];
  for (const match of text.matchAll(URGENCY)) {
    const date = nearbyDate(dates, match.index, match[0].length);
    if (!date) darkPatterns.push({ kind: "urgency", sample: match[0] });
    else if (date.time !== null && date.time < now)
      darkPatterns.push({ kind: "expired", sample: text.slice(match.index, match.index + 80) });
    else datedDeadlines.push(text.slice(Math.max(0, match.index - 20), match.index + 100).trim());
  }
  for (const match of text.matchAll(OFFER_END)) {
    const date = dates.find((item) => item.index >= match.index && item.index <= match.index + match[0].length + 40);
    if (date?.time !== null && date?.time !== undefined && date.time < now)
      darkPatterns.push({ kind: "expired", sample: text.slice(match.index, match.index + 80) });
  }
  for (const match of text.matchAll(SCARCITY)) darkPatterns.push({ kind: "scarcity", sample: match[0] });
  for (const label of checkboxes(markup)) darkPatterns.push({ kind: "preticked", sample: label });
  const choices = [
    ...[...markup.matchAll(/<(a|button|label)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((match) => textOf(match[2])),
    ...[...markup.matchAll(/<input\b[^>]*>/gi)].map((match) => attrOf(match[0], "value") || "")
  ];
  for (const label of choices)
    if (label.length >= 6 && label.length <= 120 && CONFIRMSHAME.test(label))
      darkPatterns.push({ kind: "confirmshame", sample: label });
  const recurring =
    prices.some((price) => price.period) && /\b(month|monthly|year|annual|annually|yearly|\/mo|\/yr)\b/i.test(text);
  const renewalVisible = RENEWAL.test(textOf(content.replace(FINE_PRINT, " ")));
  const renewalFine = [...content.matchAll(FINE_PRINT)].some((match) => RENEWAL.test(textOf(match[0])));
  if (recurring && renewalFine && !renewalVisible)
    darkPatterns.push({
      kind: "renewal",
      sample: textOf([...content.matchAll(FINE_PRINT)].find((match) => RENEWAL.test(textOf(match[0])))?.[0]).slice(
        0,
        100
      )
    });
  const trial = TRIAL.test(text);

  return {
    kind,
    url,
    h1,
    heroCtas: heroCtas.slice(0, 8).map((cta) => cta.label),
    ctaCount: allCtas.length,
    proof: proofAt.length > 0,
    proofSample: proofSample.slice(0, 60),
    proofNearCta: ctaIndex >= 0 && proofAt.some((index) => Math.abs(index - ctaIndex) <= NEAR),
    prices: prices.length,
    priceSample: [...new Set(prices.map((price) => price.value))].slice(0, 4),
    distinctPrices: new Set(prices.map((price) => price.value)).size,
    pricesWithPeriod: prices.filter((price) => price.period).length,
    hiddenPrice: HIDDEN_PRICE.test(text),
    recommended: RECOMMENDED.test(text) || RECOMMENDED_MARKUP.test(content),
    included,
    riskReversal: riskAt.length > 0,
    riskSample: riskAt[0]?.phrase || "",
    riskNearPrice,
    faq,
    trial,
    cardStated: CARD_STATED.test(text),
    afterTrialStated: AFTER_TRIAL.test(text),
    recurring,
    forms: formsIn(content),
    darkPatterns: darkPatterns.slice(0, 12).map((item) => ({ ...item, sample: clean(item.sample).slice(0, 120) })),
    datedDeadlines: datedDeadlines.slice(0, 3)
  };
}

const DARK = {
  countdown: {
    severity: "warning",
    title: "Countdown timer with no real deadline",
    why: "A timer that restarts for every visitor, or counts down to no stated date, is fake urgency. The FTC and EU consumer law treat it as a dark pattern, visitors who notice it stop trusting every other claim on the page, and it can trigger refunds and chargebacks.",
    fix: 'Remove the timer. If an offer really ends, state the date in words (for example "Price rises to $49 on 1 March") and end the offer on that date.',
    acceptance: "No countdown is shown unless it counts to a fixed, stated date that is the same for every visitor."
  },
  expired: {
    severity: "warning",
    title: "A deadline on the page has already passed",
    why: "An offer that says it ends on a date that is gone, yet is still shown, tells visitors the deadline was never real. That is evergreen urgency, a dark pattern, and it undermines the rest of the page.",
    fix: "Remove the expired offer or deadline, or update it to the real current terms.",
    acceptance: "Every deadline shown on the page is in the future."
  },
  urgency: {
    severity: "warning",
    title: '"Limited time" claims with no date',
    why: 'Urgency without a stated end date reads as permanent pressure. Regulators class evergreen "limited time" banners as fake urgency, and buyers who see the same banner twice stop believing it.',
    fix: "Delete the phrase, or replace it with the real end date in words. Real reasons to act now (a dated price change, a cohort start date) are fine when they are true.",
    acceptance: "Every urgency claim on the page names a real date, or is removed."
  },
  scarcity: {
    severity: "warning",
    title: "Scarcity or live-activity claims that may not be real",
    why: '"Only 3 left" and "12 people are viewing this" only help when they are live and true. Made-up counts are a dark pattern the FTC has acted on, and on a software or service page there is rarely real stock to run out of.',
    fix: "Show a count only if it comes from live stock or booking data. Otherwise remove it and let proof (customer quotes, numbers you can back up) do the work.",
    acceptance: "Any count shown is read from live data, or the claim is gone."
  },
  preticked: {
    severity: "warning",
    title: "Add-ons or opt-ins are pre-ticked",
    why: "A box ticked for the buyer (an add-on, a newsletter, a partner offer) is sneaking into the basket. It is banned for paid extras under EU consumer law, GDPR does not accept pre-ticked consent, and it causes refund requests.",
    fix: "Leave every optional box unticked and let the buyer choose. Describe the add-on and its price next to the box.",
    acceptance: "No optional checkbox is ticked when the page loads."
  },
  confirmshame: {
    severity: "notice",
    title: "Opt-out text shames the visitor",
    why: 'Decline links like "No thanks, I hate saving money" are confirmshaming. They might lift a click today but make the brand feel pushy, and they are named in the FTC\'s dark patterns report.',
    fix: 'Use a neutral decline such as "No thanks" or "Not now".',
    acceptance: "Every decline option uses neutral wording."
  },
  renewal: {
    severity: "warning",
    title: "Auto-renewal is only in the fine print",
    why: "If a plan renews automatically, the buyer must see that before paying. Hiding it in small print is a dark pattern under the FTC's negative option rules and many US state auto-renewal laws, and it is a top cause of chargebacks.",
    fix: 'State the renewal plainly next to the price, for example "Renews at $29/month until you cancel. Cancel anytime in settings."',
    acceptance: "The renewal terms appear in normal text next to the price."
  }
};

/** @typedef {NonNullable<ReturnType<typeof buyingPageFacts>>} BuyingFacts */

/** @param {{ pages?: import("./audit/types").AuditPage[], skipTitles?: Set<string> | string[] }} input crawled pages and base titles another check already covers
 * @description Reviews the landing and pricing pages for buying psychology: the summary per page and the findings. */
export function buildBuyingPsychology({ pages = [], skipTitles = [] } = {}) {
  const skip = new Set(skipTitles);
  const seen = new Set();
  const unique = /** @type {BuyingFacts[]} */ (pages.map((page) => page.buying).filter(Boolean)).filter((item) => {
    const key = pathOf(item.url).replace(/\/$/, "") || "/";
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (!unique.length) return { summary: null, findings: [] };
  const rendered = new Set(pages.filter((page) => page.rendered?.firstScreen).map((page) => page.buying?.url));
  /** @type {Map<string, { local: boolean, facts: NonNullable<import("./audit/types").RenderedPageFacts["phoneFirstScreen"]> }>} */
  const phoneScreens = new Map();
  for (const page of pages) {
    const facts = page.rendered?.phoneFirstScreen;
    if (!facts || !page.buying?.url) continue;
    const local =
      Boolean(page.rendered?.phoneHrefs?.length) ||
      (page.rendered?.schemaTypes || []).some((type) => isLocalBusinessType(String(type)));
    phoneScreens.set(page.buying.url, { local, facts });
  }
  /** @type {import("./audit/types").AuditFinding[]} */
  const findings = [];
  /** @param {BuyingFacts} item @param {string} severity @param {string} title @param {string} why @param {string} evidence @param {string} fix @param {string} acceptance @param {Record<string, unknown>} [extra] */
  const add = (item, severity, title, why, evidence, fix, acceptance, extra = {}) => {
    if (skip.has(title) || skip.has(`${title} on ${labelOf(item.url)}`)) return;
    findings.push({
      type: "issue",
      severity,
      title: `${title} on ${labelOf(item.url)}`,
      why,
      evidence,
      fix,
      acceptance,
      confidence: "verified",
      effort: "30-60 min",
      workType: "content",
      source: "buying-psychology",
      pageUrl: item.url,
      pageLabel: labelOf(item.url),
      affectedPages: [{ url: item.url }],
      ...extra
    });
  };
  /** @param {BuyingFacts} item */
  const generic = (item) =>
    item.kind === "home" && Boolean(item.h1) && (GENERIC_H1.test(item.h1) || item.h1.split(/\s+/).length < 3);
  /** @param {BuyingFacts} item */
  const priced = (item) => item.kind === "pricing" || item.distinctPrices >= 2;

  for (const item of unique) {
    const path = pathOf(item.url);
    if (item.kind === "home" && !item.heroCtas.length && !rendered.has(item.url))
      add(
        item,
        "warning",
        "No clear call to action at the top",
        "Visitors decide in the first screen. If the headline area has no button, they have to hunt for the next step, and most leave instead.",
        `${path} has no button or button-styled link between the top of the page and the first section heading.`,
        'Put one primary button with a specific verb ("Start free audit", "Book a call") right under the headline.',
        "The page shows one primary button before the first section."
      );
    if (item.heroCtas.length > MANY_CTAS)
      add(
        item,
        "notice",
        "Too many competing calls to action at the top",
        "Several equal buttons at the top split attention. One primary action, with at most one quieter secondary option, converts better because the next step is obvious.",
        `${path} offers ${item.heroCtas.length} ${forCount(item.heroCtas.length, "action", "actions")} before the first section: ${item.heroCtas
          .slice(0, 5)
          .map((label) => quote(label, 30))
          .join(", ")}.`,
        "Keep one primary button and at most one secondary link in the headline area. Move the rest lower down the page.",
        "The headline area shows one primary action and at most one secondary one."
      );
    if (generic(item))
      add(
        item,
        "notice",
        "Headline doesn't say what you do",
        "The headline is the first thing a buyer reads. A generic or brand-only headline makes them work out what you sell and for whom; a specific outcome tells them they're in the right place.",
        `The H1 on ${path} is ${quote(item.h1, 80)}.`,
        'Rewrite the H1 to name the outcome and the buyer, for example "Fix the SEO issues costing your store sales" rather than "Welcome to Acme".',
        "The H1 names a specific outcome or offer."
      );
    if (!item.proof)
      add(
        item,
        "notice",
        "No customer proof",
        item.kind === "pricing"
          ? 'The pricing page is where buyers hesitate most. A real quote, rating or result next to the plans answers "is it worth it?" at the moment they ask.'
          : "Buyers look for evidence that people like them got the result: quotes, ratings, logos or case studies. Without it, they only have your word.",
        `${path} shows no testimonials, ratings, customer logos, customer counts or case studies.`,
        "Add two or three real customer quotes with a name and role, a rating you can link to, or a short case study, close to the main button. Use only proof you can back up.",
        "The page shows real customer proof."
      );
    else if (item.kind === "home" && item.heroCtas.length && !item.proofNearCta)
      add(
        item,
        "notice",
        "Customer proof sits far from the main button",
        "Proof works best where the decision happens. When testimonials sit far below the first call to action, most visitors never see them before choosing.",
        `${path} has proof (${quote(item.proofSample, 40)}) but not near the first button (${quote(item.heroCtas[0], 30)}).`,
        "Move a short proof line (a rating, a customer count you can back up, or one quote) next to the first button.",
        "A proof line appears in the first section, next to the primary button."
      );
    if (priced(item) && item.prices && !item.riskReversal)
      add(
        item,
        "warning",
        "No risk reversal near the price",
        'The price is where buyers worry about losing money. A refund policy, guarantee, free trial or "cancel anytime" next to it removes that risk and is one of the cheapest conversion lifts.',
        `${path} shows prices (${item.priceSample.join(", ")}) but no refund, guarantee, trial or cancel-anytime terms.`,
        'State your real refund or cancellation terms in one line under the price, for example "Full refund within 14 days" or "Cancel anytime". Only promise what you honour.',
        "The page states refund, guarantee, trial or cancellation terms near the price."
      );
    else if (priced(item) && item.prices && !item.riskNearPrice)
      add(
        item,
        "notice",
        "Refund or cancellation terms are far from the price",
        "Risk reversal only helps if buyers see it while they look at the price. Terms buried further down the page do little.",
        `${path} mentions ${quote(item.riskSample, 40)}, but not near the prices.`,
        "Repeat the refund, trial or cancel-anytime line directly under the price or the plan button.",
        "Risk-reversal terms appear next to the price."
      );
    if (item.kind === "pricing" && !item.prices)
      add(
        item,
        "notice",
        "No prices shown",
        'Buyers who reach a pricing page want a number. Hiding it behind "contact us" sends many to a competitor who shows one, and leaves the rest guessing.',
        `${path} shows no prices${item.hiddenPrice ? " and asks visitors to contact sales instead" : ""}.`,
        'Show at least a starting price ("From $49/month") for each plan, even if large deals are quoted.',
        "The pricing page shows a price or starting price for each plan."
      );
    if (priced(item) && item.prices && !item.pricesWithPeriod)
      add(
        item,
        "notice",
        "Prices don't say what they cover",
        "A bare number leaves buyers guessing whether it is monthly, yearly, per user or one-off. Uncertainty at the price is a common reason to leave.",
        `${path} shows ${item.priceSample.join(", ")} with no billing period or unit next to it.`,
        'Put the unit right after each price: "/month", "per user", "one-time", "billed yearly".',
        "Each price states its billing period or unit."
      );
    if (item.kind === "pricing" && item.distinctPrices >= 3 && !item.recommended)
      add(
        item,
        "notice",
        "No recommended plan among several",
        "With three or more plans, buyers freeze when nothing is highlighted. Marking the plan most customers choose gives them a safe default.",
        `${path} lists ${item.distinctPrices} ${forCount(item.distinctPrices, "price", "prices")} with no "Most popular" or "Recommended" marker.`,
        'Highlight the plan most customers really pick with a label such as "Most popular" and a stronger button.',
        "One plan is visibly marked as recommended."
      );
    if (item.kind === "pricing" && item.prices && item.included < 3)
      add(
        item,
        "notice",
        "Plans don't list what's included",
        "Buyers compare plans by what they get. A price without a list of inclusions makes the choice a guess.",
        `${path} has prices but no list or table of what each plan includes.`,
        "Under each plan, list the three to six things it includes, and what changes between plans.",
        "Each plan lists what it includes."
      );
    if (item.trial && !item.cardStated)
      add(
        item,
        "notice",
        "Free trial doesn't say whether a card is needed",
        '"Do I need a card?" is the first question a trial raises. Answering it next to the button removes a reason to hesitate, whichever the answer is.',
        `${path} offers a trial but never says whether a card is required.`,
        'Add one honest line by the trial button: "No card needed" or "Card required, cancel before day 14 and you won\'t be charged".',
        "The trial offer states whether a card is required."
      );
    if (priced(item) && item.trial && item.recurring && !item.afterTrialStated)
      add(
        item,
        "warning",
        "Trial terms don't say what happens after the trial",
        "Buyers need to know what they'll be charged when a trial ends. Leaving it out feels like a trap, breaks auto-renewal rules in many places, and leads to chargebacks.",
        `${path} offers a trial on a recurring plan but never says what happens when it ends.`,
        'State it plainly: "After 14 days, $29/month until you cancel. We\'ll email you 3 days before."',
        "The trial offer states the price and renewal after the trial."
      );
    if (item.kind === "pricing" && !item.faq)
      add(
        item,
        "notice",
        "No FAQ to answer buying objections",
        "Questions about refunds, contracts, upgrades and what happens to data stop sales at the pricing page. A short FAQ there answers them before they turn into a lost buyer.",
        `${path} has no FAQ or questions section.`,
        "Add four to six short questions under the plans: refunds, cancelling, switching plans, payment methods, and what's included.",
        "The pricing page has a short FAQ."
      );
    if (!rendered.has(item.url) && item.forms.some((fields) => fields > FORM_FIELDS))
      add(
        item,
        "notice",
        "Signup form asks for too many fields",
        "Every extra field cuts signups. Ask only what you need to start, and collect the rest later.",
        `A form on ${path} asks for ${Math.max(...item.forms)} ${forCount(Math.max(...item.forms), "field", "fields")}.`,
        `Cut the form to ${FORM_FIELDS} fields or fewer, usually name and email, and ask the rest after signup.`,
        `No signup form on the page asks for more than ${FORM_FIELDS} fields.`
      );
    const phone = phoneScreens.get(item.url);
    if (item.kind === "home" && phone && phone.local) {
      const screen = phone.facts;
      const at = `On a ${screen.width}×${screen.fold} phone screen, ${path}`;
      if (!screen.call && !screen.book)
        add(
          item,
          "warning",
          "Phone visitors can't call or book from the first screen",
          "Most local searches happen on a phone, and a visitor from an ad or the map pack decides in the first screen. If there is no number to tap and no booking or quote button before they scroll, many go back and tap the next business.",
          `${at} shows no tap-to-call number and no booking or quote button before scrolling.`,
          'Put a tap-to-call link (<a href="tel:…">) and one booking or quote button in the header or hero on small screens, for example a sticky bar with "Call" and "Book".',
          "On a phone, a tap-to-call link and a booking or quote button show before scrolling.",
          { workType: "design" }
        );
      else if (!screen.call)
        add(
          item,
          "notice",
          "No tap-to-call number on the phone first screen",
          "Many local buyers would rather call than fill in a form. Your number is on the page, but phone visitors have to scroll to find it.",
          `${at} shows ${quote(screen.book, 30)} but no tap-to-call number before scrolling.`,
          'Show the number as a tap-to-call link (<a href="tel:…">) in the header on small screens.',
          "On a phone, a tap-to-call link shows before scrolling.",
          { workType: "design" }
        );
      if (!screen.proof)
        add(
          item,
          "notice",
          "No rating or reviews on the phone first screen",
          "A star rating or review count is the quickest proof a local buyer looks for. On a phone, if it sits below the fold, most visitors never see it before choosing.",
          `${at} shows no star rating, review count or rating badge before scrolling.`,
          'Add one short proof line near the top on small screens, such as "4.9 ★ from 212 Google reviews", using a rating you can link to.',
          "On a phone, a rating or review count shows before scrolling.",
          { workType: "design" }
        );
    }
    for (const [kind, copy] of Object.entries(DARK)) {
      const hits = item.darkPatterns.filter((pattern) => pattern.kind === kind);
      if (hits.length)
        add(
          item,
          copy.severity,
          copy.title,
          copy.why,
          `${path}: ${listed(hits.map((pattern) => quote(pattern.sample, 80)))}.`,
          copy.fix,
          copy.acceptance,
          { darkPattern: kind, reference: FTC_DARK_PATTERNS }
        );
    }
  }

  /** @type {[string, string, (item: BuyingFacts) => boolean][]} */
  const checks = [
    [
      "cta",
      "One clear call to action at the top",
      (item) => (item.kind !== "home" || item.heroCtas.length > 0) && item.heroCtas.length <= MANY_CTAS
    ],
    ["headline", "Specific headline", (item) => item.kind !== "home" || (Boolean(item.h1) && !generic(item))],
    ["proof", "Customer proof", (item) => item.proof],
    ["risk", "Risk reversal near the price", (item) => !item.prices || item.riskNearPrice],
    ["clarity", "Clear prices", (item) => item.kind !== "pricing" || (item.prices > 0 && item.pricesWithPeriod > 0)],
    ["faq", "Objections answered", (item) => item.kind !== "pricing" || item.faq],
    ["honest", "No dark patterns", (item) => !item.darkPatterns.length]
  ];
  const summary = {
    pages: unique.map((item) => ({
      url: item.url,
      kind: item.kind,
      checks: Object.fromEntries(checks.map(([key, , pass]) => [key, Boolean(pass(item))])),
      darkPatterns: item.darkPatterns.map((pattern) => pattern.kind),
      datedDeadlines: item.datedDeadlines
    })),
    checks: checks.map(([key, label]) => ({ key, label })),
    darkPatterns: unique.reduce((total, item) => total + item.darkPatterns.length, 0),
    issues: findings.length
  };
  return { summary, findings };
}
