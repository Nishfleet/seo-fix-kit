import { detectLanguage } from "./coverage-rules.js";

const LIST = 4;
const MIN_WORDS = 200;
const HARD_READING = 30;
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
const AN_BEFORE = /\ba ([aeio][a-z]+)\b/gi;
const A_EXCEPTIONS = /^(one|once|eu|ufo|uni|use|usu|uti|ure)/i;

const pathOf = (url) => {
  try {
    const parsed = new URL(url);
    return `${parsed.pathname}${parsed.search}` || "/";
  } catch {
    return String(url || "");
  }
};
const listed = (items) => {
  const unique = [...new Set(items)];
  const shown = unique.slice(0, LIST).join(", ");
  return unique.length > LIST ? `${shown} and ${unique.length - LIST} more` : shown;
};

function syllables(word = "") {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (clean.length <= 3) return 1;
  const groups = clean
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "")
    .match(/[aeiouy]{1,2}/g);
  return Math.max(groups?.length || 1, 1);
}

export function readingEase(text = "") {
  const sentences = String(text)
    .split(/[.!?]+(?:\s|$)/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.split(/\s+/).length >= 3);
  const words = sentences.flatMap((sentence) => sentence.split(/\s+/)).filter((word) => /[a-z]/i.test(word));
  if (sentences.length < 5 || words.length < 100) return null;
  const total = words.reduce((sum, word) => sum + syllables(word), 0);
  return Math.round(206.835 - 1.015 * (words.length / sentences.length) - 84.6 * (total / words.length));
}

export function writingSlips(text = "") {
  const slips = [];
  for (const word of String(text).match(/\b[a-z]{4,}\b/gi) || []) {
    const right = MISSPELLINGS[word.toLowerCase()];
    if (right) slips.push(`"${word}" (${right})`);
  }
  for (const match of String(text).matchAll(/\b([a-z]{2,})\s+\1\b/gi))
    if (
      !/\s[A-Z]/.test(match[0]) &&
      !/^(that|had|is|bye|no|so|very|ha|bla|blah|chop|knock|tut|bora|cha|aye)$/i.test(match[1])
    )
      slips.push(`"${match[0]}" (repeated word)`);
  for (const match of String(text).matchAll(AN_BEFORE))
    if (!A_EXCEPTIONS.test(match[1])) slips.push(`"${match[0]}" (an ${match[1]})`);
  return [...new Set(slips)];
}

export function writingFindings({ pages = [] } = {}) {
  const findings = [];
  const english = pages
    .filter((page) => page.isHtml !== false && page.status >= 200 && page.status < 300)
    .map((page) => ({ page, text: page.rendered?.bodyText || page.static?.bodyText || "" }))
    .filter(
      ({ page, text }) =>
        (page.rendered?.wordCount || page.static?.wordCount || 0) >= MIN_WORDS &&
        detectLanguage(text) === "en" &&
        /^en\b|^$/i.test(String(page.rendered?.lang || page.static?.lang || ""))
    );
  const label = ({ page }) => pathOf(page.finalUrl || page.url);

  const hard = english
    .map((item) => ({ ...item, score: readingEase(item.text) }))
    .filter((item) => item.score !== null && item.score < HARD_READING);
  if (hard.length)
    findings.push({
      type: "issue",
      severity: "notice",
      title: "Pages are hard to read",
      why: "Long sentences and long words make visitors work harder, so more of them leave before they reach the point. Plain writing also gets quoted more often in AI answers.",
      evidence: `Flesch reading ease under ${HARD_READING} (very difficult): ${listed(hard.map((item) => `${label(item)} (${item.score})`))}.`,
      fix: "Split long sentences, swap jargon for everyday words, and use lists for steps. Aim for a score of 50 or more on pages for the general public.",
      confidence: "needs-review",
      effort: "30-90 min",
      source: "https://developers.google.com/search/docs/fundamentals/creating-helpful-content"
    });

  const slips = english
    .map((item) => ({ ...item, slips: writingSlips(item.text) }))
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
