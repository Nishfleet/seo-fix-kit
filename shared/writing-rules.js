/** @typedef {import("./audit/types").AuditPage} AuditPage */

import { detectLanguage } from "./coverage-rules.js";
import { MISSPELLINGS_BY_LANGUAGE } from "./misspellings.js";
import { READABILITY, readability } from "./readability.js";

const LIST = 4;
const MIN_WORDS = 200;
/** @type {Record<string, string>} */
const MISSPELLINGS = Object.fromEntries(
  `accomodate:accommodate acheive:achieve accross:across adress:address agressive:aggressive alot:a lot apparantly:apparently
  arguement:argument basicly:basically begining:beginning beleive:believe belive:believe buisness:business calender:calendar
  catagory:category cemetary:cemetery collegue:colleague comming:coming commited:committed commitee:committee completly:completely
  concious:conscious definately:definitely definatly:definitely dependant:dependent desicion:decision develope:develop
  diffrent:different dissapoint:disappoint embarass:embarrass enviroment:environment existance:existence experiance:experience
  familar:familiar finaly:finally foward:forward freind:friend goverment:government gaurantee:guarantee garantee:guarantee
  happend:happened harrass:harass immediatly:immediately independant:independent intresting:interesting knowlege:knowledge
  libary:library lisence:licence maintainance:maintenance managment:management millenium:millennium mischievious:mischievous
  neccessary:necessary necesary:necessary noticable:noticeable occassion:occasion occured:occurred occurence:occurrence
  oppurtunity:opportunity opertunity:opportunity paralell:parallel particulary:particularly persue:pursue posession:possession
  potentialy:potentially prefered:preferred privelege:privilege probaly:probably proffesional:professional profesional:professional
  publically:publicly realy:really recieve:receive reccomend:recommend recomend:recommend refered:referred relevent:relevant
  religous:religious remeber:remember resturant:restaurant rythm:rhythm seperate:separate seperately:separately sucess:success
  succesful:successful successfull:successful suprise:surprise tommorow:tomorrow tomorow:tomorrow tounge:tongue truely:truly
  untill:until wierd:weird wich:which writting:writing yeild:yield accesible:accessible acessible:accessible adverstising:advertising
  analize:analyse assistence:assistance availible:available avaliable:available benifit:benefit bussiness:business
  cancelation:cancellation catagories:categories cheif:chief comparision:comparison competetive:competitive consistant:consistent
  convienient:convenient custumer:customer costumer:customer delivary:delivery discription:description efficent:efficient
  eligable:eligible excellant:excellent garanteed:guaranteed hieght:height informations:information inovative:innovative
  installtion:installation intergrate:integrate langauge:language liason:liaison maintanance:maintenance occuring:occurring
  payed:paid perfomance:performance persuit:pursuit priviledge:privilege procede:proceed purchace:purchase questionaire:questionnaire
  recomendation:recommendation reponse:response responsable:responsible secretery:secretary similiar:similar strenght:strength
  technicaly:technically temperture:temperature thier:their throught:through tranfer:transfer usefull:useful vaccum:vacuum
  wheather:whether wether:whether`
    .split(/\s+/)
    .filter(Boolean)
    .map((pair) => pair.split(":"))
);
const AN_BEFORE = /(?<![\w-])a ([aeioAEIO][a-z]+)\b/g;
const A_EXCEPTIONS = /^(one|once|eu|ufo|uni|use|usu|uti|ure)/i;

/** @param {string} [url] */
const pathOf = (url) => {
  try {
    const parsed = new URL(String(url));
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};
/** @param {string[]} items */
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, LIST).join(", ");
  return unique.length > LIST ? `${shown} and ${unique.length - LIST} more` : shown;
};

/** @param {string} [text] @param {string} [lang] */
export function readingEase(text = "", lang = "en") {
  return readability(text, lang)?.score ?? null;
}

/** @param {string} [text] @param {string} [lang] */
export function writingSlips(text = "", lang = "en") {
  /** @type {string[]} */
  const slips = [];
  if (lang !== "en") {
    const list = MISSPELLINGS_BY_LANGUAGE[lang] || {};
    for (const word of String(text).match(/[\p{L}']{4,}/gu) || []) {
      const right = list[word.toLowerCase()];
      if (right) slips.push(`"${word}" (${right})`);
    }
    return [...new Set(slips)];
  }
  for (const word of String(text).match(/\b[a-z]{4,}\b/gi) || []) {
    const right = MISSPELLINGS[word.toLowerCase()];
    if (right) slips.push(`"${word}" (${right})`);
  }
  for (const match of String(text).matchAll(/\b([a-z]{2,})[ \t]+\1\b/gi))
    if (
      !/\s[A-Z]/.test(match[0]) &&
      !/^(that|had|is|bye|no|so|very|ha|bla|blah|chop|knock|tut|bora|cha|aye)$/i.test(match[1])
    )
      slips.push(`"${match[0]}" (repeated word)`);
  for (const match of String(text).matchAll(AN_BEFORE))
    if (!A_EXCEPTIONS.test(match[1])) slips.push(`"${match[0]}" (an ${match[1]})`);
  return [...new Set(slips)];
}

/** @param {{ pages?: AuditPage[] }} [report] */
export function writingFindings({ pages = [] } = {}) {
  const findings = [];
  const readable = pages
    .filter((page) => page.isHtml !== false && Number(page.status) >= 200 && Number(page.status) < 300)
    .filter((page) => (page.rendered?.wordCount || page.static?.wordCount || 0) >= MIN_WORDS)
    .map((page) => {
      const text = page.rendered?.bodyText || page.static?.bodyText || "";
      const declared = String(page.rendered?.lang || page.static?.lang || "")
        .toLowerCase()
        .split("-")[0];
      const lang = detectLanguage(text);
      return { page, text, lang: lang && (!declared || declared === lang) ? lang : null };
    })
    .filter(
      /** @param {{ page: AuditPage, text: string, lang: string | null }} item @returns {item is { page: AuditPage, text: string, lang: string }} */
      (item) => Boolean(item.lang && READABILITY[item.lang])
    );
  /** @param {{ page: AuditPage }} item */
  const label = ({ page }) => pathOf(page.finalUrl || page.url);

  const hard = readable
    .map((item) => ({ ...item, result: readability(item.text, item.lang) }))
    .filter((item) => item.result?.hard);
  if (hard.length)
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Pages are hard to read",
      why: "Long sentences and long words make visitors work harder, so more of them leave before they reach the point. Plain writing also gets quoted more often in AI answers.",
      evidence: `Very difficult to read, scored with the formula for each page's language: ${listed(
        hard.map((item) => `${label(item)} (${item.result?.formula} ${item.result?.score})`)
      )}.`,
      fix: `Split long sentences, swap jargon for everyday words, and use lists for steps. On pages for the general public aim for ${listed(
        [...new Set(hard.map((item) => item.lang))].map(
          (lang) => `${READABILITY[lang].goal}+ on ${READABILITY[lang].name}`
        )
      )}.`,
      confidence: "needs-review",
      effort: "30-90 min",
      source: "https://developers.google.com/search/docs/fundamentals/creating-helpful-content"
    });

  const slips = readable
    .map((item) => ({ ...item, slips: writingSlips(item.text, item.lang) }))
    .filter((item) => item.slips.length);
  if (slips.length)
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Spelling and grammar slips",
      why: "Typos make a business look careless, which costs trust and sales. Google's quality guidelines also treat sloppy writing as a sign of low effort.",
      evidence: slips
        .slice(0, LIST)
        .map((item) => `${label(item)}: ${item.slips.slice(0, 3).join(", ")}`)
        .join("; ")
        .concat("."),
      fix: "Correct each slip. Run new copy through a spell checker before publishing.",
      confidence: "needs-review",
      effort: "5-15 min",
      workType: "content"
    });

  return findings;
}
