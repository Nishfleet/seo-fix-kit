const ALL = "*";

export const CITATION_DIRECTORIES = Object.freeze([
  {
    id: "bing",
    name: "Bing Places",
    domain: "bingplaces.com",
    submit: "https://www.bingplaces.com/",
    countries: ALL,
    tier: 1,
    searchable: false
  },
  {
    id: "apple",
    name: "Apple Business Connect",
    domain: "businessconnect.apple.com",
    submit: "https://businessconnect.apple.com/",
    countries: ALL,
    tier: 1,
    searchable: false
  },
  {
    id: "chatgpt",
    name: "ChatGPT (Business Hub)",
    domain: "chatgpt.com",
    submit: "https://chatgpt.com/business-hub",
    countries: ALL,
    tier: 1,
    searchable: false
  },
  {
    id: "facebook",
    name: "Facebook",
    domain: "facebook.com",
    submit: "https://www.facebook.com/pages/create",
    countries: ALL,
    tier: 1
  },
  {
    id: "yelp",
    name: "Yelp",
    domain: "yelp.com",
    submit: "https://biz.yelp.com/",
    countries: ["US", "CA", "GB", "AU", "IE", "NZ", "DE", "FR", "ES", "IT", "NL", "AT", "CH", "BE"],
    tier: 1
  },
  {
    id: "bbb",
    name: "Better Business Bureau",
    domain: "bbb.org",
    submit: "https://www.bbb.org/get-listed",
    countries: ["US", "CA"],
    tier: 1
  },
  {
    id: "foursquare",
    name: "Foursquare",
    domain: "foursquare.com",
    submit: "https://foursquare.com/add-place",
    countries: ALL,
    tier: 1
  },
  {
    id: "linkedin",
    name: "LinkedIn company page",
    domain: "linkedin.com",
    submit: "https://www.linkedin.com/company/setup/new/",
    countries: ALL,
    tier: 2
  },
  {
    id: "nextdoor",
    name: "Nextdoor",
    domain: "nextdoor.com",
    submit: "https://business.nextdoor.com/",
    countries: ["US", "GB", "CA", "AU", "NL", "DE", "FR", "ES", "IT"],
    tier: 1
  },
  {
    id: "yellowpages-us",
    name: "Yellow Pages",
    domain: "yellowpages.com",
    submit: "https://www.yellowpages.com/",
    countries: ["US"],
    tier: 1
  },
  {
    id: "chamber",
    name: "ChamberofCommerce.com",
    domain: "chamberofcommerce.com",
    submit: "https://www.chamberofcommerce.com/",
    countries: ["US"],
    tier: 2
  },
  { id: "manta", name: "Manta", domain: "manta.com", submit: "https://www.manta.com/", countries: ["US"], tier: 2 },
  {
    id: "mapquest",
    name: "MapQuest",
    domain: "mapquest.com",
    submit: "https://www.mapquest.com/",
    countries: ["US", "CA"],
    tier: 2
  },
  {
    id: "hotfrog",
    name: "Hotfrog",
    domain: "hotfrog.com",
    submit: "https://www.hotfrog.com/",
    countries: ["US"],
    tier: 3
  },
  {
    id: "brownbook",
    name: "Brownbook",
    domain: "brownbook.net",
    submit: "https://www.brownbook.net/",
    countries: ALL,
    tier: 3
  },
  {
    id: "merchantcircle",
    name: "MerchantCircle",
    domain: "merchantcircle.com",
    submit: "https://www.merchantcircle.com/",
    countries: ["US"],
    tier: 3
  },
  { id: "ezlocal", name: "EZlocal", domain: "ezlocal.com", submit: "https://ezlocal.com/", countries: ["US"], tier: 3 },
  {
    id: "alignable",
    name: "Alignable",
    domain: "alignable.com",
    submit: "https://www.alignable.com/",
    countries: ["US", "CA"],
    tier: 3
  },
  {
    id: "trustpilot",
    name: "Trustpilot",
    domain: "trustpilot.com",
    submit: "https://business.trustpilot.com/",
    countries: ALL,
    tier: 2
  },
  { id: "yell", name: "Yell", domain: "yell.com", submit: "https://www.yell.com/", countries: ["GB"], tier: 1 },
  {
    id: "thomsonlocal",
    name: "Thomson Local",
    domain: "thomsonlocal.com",
    submit: "https://www.thomsonlocal.com/",
    countries: ["GB"],
    tier: 2
  },
  {
    id: "freeindex",
    name: "FreeIndex",
    domain: "freeindex.co.uk",
    submit: "https://www.freeindex.co.uk/",
    countries: ["GB"],
    tier: 2
  },
  { id: "scoot", name: "Scoot", domain: "scoot.co.uk", submit: "https://www.scoot.co.uk/", countries: ["GB"], tier: 3 },
  {
    id: "yellowpages-ca",
    name: "Yellow Pages Canada",
    domain: "yellowpages.ca",
    submit: "https://www.yellowpages.ca/",
    countries: ["CA"],
    tier: 1
  },
  { id: "411", name: "411.ca", domain: "411.ca", submit: "https://www.411.ca/", countries: ["CA"], tier: 2 },
  {
    id: "yellowpages-au",
    name: "Yellow Pages Australia",
    domain: "yellowpages.com.au",
    submit: "https://www.yellowpages.com.au/",
    countries: ["AU"],
    tier: 1
  },
  {
    id: "truelocal",
    name: "True Local",
    domain: "truelocal.com.au",
    submit: "https://www.truelocal.com.au/",
    countries: ["AU"],
    tier: 1
  },
  {
    id: "justdial",
    name: "Justdial",
    domain: "justdial.com",
    submit: "https://www.justdial.com/",
    countries: ["IN"],
    tier: 1
  },
  {
    id: "sulekha",
    name: "Sulekha",
    domain: "sulekha.com",
    submit: "https://www.sulekha.com/",
    countries: ["IN"],
    tier: 2
  },
  {
    id: "indiamart",
    name: "IndiaMART",
    domain: "indiamart.com",
    submit: "https://seller.indiamart.com/",
    countries: ["IN"],
    tier: 2
  },
  {
    id: "gelbeseiten",
    name: "Gelbe Seiten",
    domain: "gelbeseiten.de",
    submit: "https://www.gelbeseiten.de/",
    countries: ["DE"],
    tier: 1
  },
  {
    id: "pagesjaunes",
    name: "PagesJaunes",
    domain: "pagesjaunes.fr",
    submit: "https://www.pagesjaunes.fr/",
    countries: ["FR"],
    tier: 1
  },
  {
    id: "paginasamarillas",
    name: "Páginas Amarillas",
    domain: "paginasamarillas.es",
    submit: "https://www.paginasamarillas.es/",
    countries: ["ES"],
    tier: 1
  },
  {
    id: "paginegialle",
    name: "PagineGialle",
    domain: "paginegialle.it",
    submit: "https://www.paginegialle.it/",
    countries: ["IT"],
    tier: 1
  },
  {
    id: "detelefoongids",
    name: "De Telefoongids",
    domain: "detelefoongids.nl",
    submit: "https://www.detelefoongids.nl/",
    countries: ["NL"],
    tier: 1
  },
  {
    id: "angi",
    name: "Angi",
    domain: "angi.com",
    submit: "https://www.angi.com/pro/",
    countries: ["US"],
    tier: 1,
    trades: ["home"]
  },
  {
    id: "houzz",
    name: "Houzz",
    domain: "houzz.com",
    submit: "https://www.houzz.com/for-pros",
    countries: ALL,
    tier: 1,
    trades: ["home"]
  },
  {
    id: "thumbtack",
    name: "Thumbtack",
    domain: "thumbtack.com",
    submit: "https://www.thumbtack.com/pro",
    countries: ["US"],
    tier: 1,
    trades: ["home"]
  },
  {
    id: "homeadvisor",
    name: "HomeAdvisor",
    domain: "homeadvisor.com",
    submit: "https://pro.homeadvisor.com/",
    countries: ["US"],
    tier: 2,
    trades: ["home"]
  },
  {
    id: "porch",
    name: "Porch",
    domain: "porch.com",
    submit: "https://pro.porch.com/",
    countries: ["US"],
    tier: 2,
    trades: ["home"]
  },
  {
    id: "buildzoom",
    name: "BuildZoom",
    domain: "buildzoom.com",
    submit: "https://www.buildzoom.com/",
    countries: ["US"],
    tier: 3,
    trades: ["home"]
  },
  {
    id: "checkatrade",
    name: "Checkatrade",
    domain: "checkatrade.com",
    submit: "https://www.checkatrade.com/",
    countries: ["GB"],
    tier: 1,
    trades: ["home"]
  },
  {
    id: "hipages",
    name: "hipages",
    domain: "hipages.com.au",
    submit: "https://hipages.com.au/",
    countries: ["AU"],
    tier: 1,
    trades: ["home"]
  },
  {
    id: "healthgrades",
    name: "Healthgrades",
    domain: "healthgrades.com",
    submit: "https://update.healthgrades.com/",
    countries: ["US"],
    tier: 1,
    trades: ["health"]
  },
  {
    id: "zocdoc",
    name: "Zocdoc",
    domain: "zocdoc.com",
    submit: "https://www.zocdoc.com/join",
    countries: ["US"],
    tier: 1,
    trades: ["health"]
  },
  {
    id: "webmd",
    name: "WebMD Care",
    domain: "webmd.com",
    submit: "https://doctor.webmd.com/",
    countries: ["US"],
    tier: 2,
    trades: ["health"]
  },
  {
    id: "practo",
    name: "Practo",
    domain: "practo.com",
    submit: "https://www.practo.com/",
    countries: ["IN"],
    tier: 1,
    trades: ["health"]
  },
  {
    id: "avvo",
    name: "Avvo",
    domain: "avvo.com",
    submit: "https://www.avvo.com/",
    countries: ["US"],
    tier: 1,
    trades: ["legal"]
  },
  {
    id: "justia",
    name: "Justia Lawyer Directory",
    domain: "justia.com",
    submit: "https://lawyers.justia.com/",
    countries: ["US"],
    tier: 1,
    trades: ["legal"]
  },
  {
    id: "tripadvisor",
    name: "Tripadvisor",
    domain: "tripadvisor.com",
    submit: "https://www.tripadvisor.com/Owners",
    countries: ALL,
    tier: 1,
    trades: ["hospitality"]
  },
  {
    id: "opentable",
    name: "OpenTable",
    domain: "opentable.com",
    submit: "https://restaurant.opentable.com/",
    countries: ALL,
    tier: 2,
    trades: ["hospitality"]
  }
]);

const TRADE_WORDS = {
  home: /remodel|renovat|contractor|kitchen|bath|plumb|roof|electric|hvac|heating|air condition|landscap|paint|clean|handyman|floor|carpent|builder|construction|pest|garage door|window|fenc|pool|tile|cabinet|moving|locksmith/,
  health:
    /dent|doctor|clinic|medical|chiro|therap|physio|optom|orthodon|dermat|pediatric|surgeon|vet\b|veterin|hospital|pharma/,
  legal: /law|attorney|lawyer|solicitor|legal|notary/,
  hospitality: /restaurant|cafe|café|bar\b|pub\b|hotel|bakery|pizza|bistro|diner|inn\b|motel|catering|brewery/
};

/** @param {...unknown} texts */
export function tradesFor(...texts) {
  const text = texts.join(" ").toLowerCase();
  return Object.entries(TRADE_WORDS)
    .filter(([, pattern]) => pattern.test(text))
    .map(([trade]) => trade);
}

/** @param {string} country @param {string[]} [trades] */
export function directoriesFor(country, trades = []) {
  return CITATION_DIRECTORIES.filter(
    (row) =>
      (row.countries === ALL || row.countries.includes(country)) &&
      (!row.trades || row.trades.some((trade) => trades.includes(trade)))
  ).sort((a, b) => a.tier - b.tier || Number(Boolean(b.trades)) - Number(Boolean(a.trades)));
}
