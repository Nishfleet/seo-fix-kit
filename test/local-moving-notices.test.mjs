import assert from "node:assert/strict";
import test from "node:test";
import { schemaNodes } from "../shared/aeo-signals.js";
import { localBusinessSchema } from "../shared/local-depth.js";
import { buildLocalSeoAudit } from "../shared/local-seo-audit.js";

const BUSINESS = { businessName: "Acme Plumbing", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" };
const CENTRAL = "0113 496 0000";
const UK = {
  ...BUSINESS,
  footer: "Acme Plumbing, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000.",
  stale: ["Acme Plumbing Leeds", "+44 113 496 0000", "4 Old Road", "LS2 7AA"]
};
const UNIT_OLD = { ...UK, stale: ["Acme Plumbing Leeds", "+44 113 496 0000", "Unit 4, Old Road", "LS2 7AA"] };
const UNIT_BOTH = {
  ...UNIT_OLD,
  address: "Unit 12, Park Row, Leeds LS1 5HD",
  footer: "Acme Plumbing, Unit 12, Park Row, Leeds LS1 5HD. Call 0113 496 0000."
};
const US = {
  businessName: "Acme Plumbing",
  phone: "(512) 555-0100",
  address: "1200 Main St, Austin, TX 78702",
  footer: "Acme Plumbing, 1200 Main St, Austin, TX 78702. (512) 555-0100",
  stale: ["Acme Plumbing Austin", "+1 512 555 0100", "400 Elm St, Suite 200", "78701"]
};
const local = (businessName, phone, address, footer, stale) => ({ businessName, phone, address, footer, stale });
const DE = local(
  "Muster Sanitär",
  "0231 4960000",
  "Parkstraße 12, 44137 Dortmund",
  "Muster Sanitär, Parkstraße 12, 44137 Dortmund. Tel. 0231 4960000.",
  ["Muster Sanitär Dortmund", "+49 231 4960000", "Altstraße 4", "44135"]
);
const FR = local(
  "Dupont Plomberie",
  "01 42 00 00 00",
  "12 rue du Parc, 75002 Paris",
  "Dupont Plomberie, 12 rue du Parc, 75002 Paris. Tél. 01 42 00 00 00.",
  ["Dupont Plomberie Paris", "+33 1 42 00 00 00", "4 rue Ancienne", "75011"]
);
const ES = local(
  "Fontanería García",
  "912 000 000",
  "Calle del Parque 12, 28013 Madrid",
  "Fontanería García, Calle del Parque 12, 28013 Madrid. Tel. 912 000 000.",
  ["Fontanería García Madrid", "+34 912 000 000", "Calle Vieja 4", "28005"]
);
const NL = local(
  "Jansen Loodgieters",
  "020 123 4567",
  "Parkweg 12, 1013 CD Amsterdam",
  "Jansen Loodgieters, Parkweg 12, 1013 CD Amsterdam. Tel. 020 123 4567.",
  ["Jansen Loodgieters Amsterdam", "+31 20 123 4567", "Oudeweg 4", "1012 AB"]
);
const IT = local(
  "Rossi Idraulica",
  "02 1234 5678",
  "Via del Parco 12, 20121 Milano",
  "Rossi Idraulica, Via del Parco 12, 20121 Milano. Tel. 02 1234 5678.",
  ["Rossi Idraulica Milano", "+39 02 1234 5678", "Via Vecchia 4", "20122"]
);
const VICTORIA = local(
  "Victoria House Dental",
  "0113 496 0000",
  "Victoria House, 12 Park Row, Leeds LS1 5HD",
  "Victoria House Dental, Victoria House, 12 Park Row, Leeds LS1 5HD. 0113 496 0000",
  ["Victoria House Dental", "+44 113 496 0000", "Victoria House, 4 Old Road", "LS2 7AA"]
);
const MILL = { ...UK, stale: ["Acme Plumbing Leeds", "+44 113 496 0000", "The Old Mill, 4 Old Road", "LS2 7AA"] };
const WELSH = local(
  "Plymio Acme",
  "029 2049 0000",
  "12 Heol y Parc, Caerdydd CF10 1AA",
  "Plymio Acme, 12 Heol y Parc, Caerdydd CF10 1AA. 029 2049 0000",
  ["Plymio Acme Caerdydd", "+44 29 2049 0000", "4 Hen Heol", "CF11 2BB"]
);
const POLISH = local(
  "Hydraulik Nowak",
  "22 123 45 67",
  "ul. Parkowa 12, 00-001 Warszawa",
  "Hydraulik Nowak, ul. Parkowa 12, 00-001 Warszawa. Tel. 22 123 45 67",
  ["Hydraulik Nowak Warszawa", "+48 22 123 45 67", "ul. Stara 4", "00-002"]
);
const COUNTY = {
  ...UK,
  address: "12 Park Row, Leeds, West Yorkshire LS1 5HD",
  footer: "Acme Plumbing, 12 Park Row, Leeds, West Yorkshire LS1 5HD. Call 0113 496 0000."
};
const node = (name, telephone, streetAddress, postalCode, type = "Plumber", addressLocality = "") => ({
  "@type": type,
  name,
  ...(telephone ? { telephone } : {}),
  address: { "@type": "PostalAddress", streetAddress, postalCode, ...(addressLocality ? { addressLocality } : {}) }
});
const graph = (...nodes) => localBusinessSchema(schemaNodes([JSON.stringify({ "@graph": nodes })]));

function rendered(blocks, extra = {}) {
  const headings = [];
  const lines = blocks.map((block) => {
    const match = /^(h[1-6]):(.*)$/s.exec(block);
    if (!match) return block;
    headings.push({ level: match[1], text: match[2] });
    return match[2];
  });
  return {
    headings,
    h1s: headings.filter((heading) => heading.level === "h1").map((heading) => heading.text),
    bodyText: lines.join(" "),
    ...extra
  };
}

async function noticeSite(notice, { schema, phoneHrefs = [], business = UK } = {}) {
  const markup = schema || graph(node(...business.stale));
  const footer = business.footer;
  const audit = await buildLocalSeoAudit(
    {
      url: "https://acme.example/",
      pages: ["/", "/services", "/about", "/contact", "/boilers", "/blog"].map((path) => ({
        url: `https://acme.example${path}`,
        localSchema: markup,
        rendered: rendered([...(path === "/about" ? notice : ["Plumbers in Leeds."]), footer], {
          schemaTypes: ["Plumber"],
          ...(path === "/about" ? { phoneHrefs } : {})
        })
      }))
    },
    business
  );
  return audit.siteChecks.schema.napMismatches.length;
}

async function branchSite(
  yorkBlocks,
  { brand = "Acme Plumbing", type = "Plumber", yorkPhone = "+44 1904 000111", yorkStale = false } = {}
) {
  const hq = node(brand, "+44 113 496 0000", "12 Park Row", "LS1 5HD", type);
  const york = yorkStale
    ? node(`${brand} York`, "+44 1904 999999", "4 Old Lane", "YO1 7ZZ", type)
    : node(`${brand} York`, yorkPhone, "1 Stonegate", "YO1 8AA", type);
  const bradford = node(`${brand} Bradford`, "+44 1274 000222", "9 Market Street", "BD1 1AA", type);
  const page = (path, schema, blocks) => ({
    url: `https://acme.example${path}`,
    localSchema: schema,
    rendered: rendered([...blocks, `${brand}, 12 Park Row, Leeds LS1 5HD. 0113 496 0000`], { schemaTypes: [type] })
  });
  const audit = await buildLocalSeoAudit(
    {
      url: "https://acme.example/",
      pages: [
        page("/", graph(hq, york, bradford), ["Welcome."]),
        page("/about", graph(hq), ["Family firm since 1990."]),
        page("/york", graph(york), yorkBlocks),
        page("/bradford", graph(bradford), [`${brand} Bradford`, "9 Market Street, Bradford BD1 1AA", "01274 000222"])
      ]
    },
    { ...BUSINESS, businessName: brand }
  );
  return audit.siteChecks.schema.napMismatches.length;
}

const OLD_PHONE = graph(node("Acme Plumbing Leeds", "+44 113 496 1111", "12 Park Row", "LS1 5HD"));
const MULTI_OLD_PHONE = graph(
  node("Acme Plumbing Leeds", "+44 113 496 1111", "12 Park Row", "LS1 5HD"),
  node("Acme Plumbing York", "+44 1904 000111", "1 Stonegate", "YO1 8AA"),
  node("Acme Plumbing Bradford", "+44 1274 000222", "9 Market Street", "BD1 1AA")
);

const STALE_HIDDEN = [
  ["no notice", ["Family run since 1990."]],
  ["one-sentence notice", ["We've moved from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."]],
  ["a short history line", ["In 2025 we left 4 Old Road, Leeds LS2 7AA."]],
  ["French notice", ["Nous avons déménagé du 4 Old Road, Leeds LS2 7AA."]],
  ["Z4", ["We have moved! From 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."]],
  ["H1", ["h2:We've moved!", "Old address: 4 Old Road, Leeds LS2 7AA.", "New address: 12 Park Row, Leeds LS1 5HD."]],
  [
    "H2",
    ["New premises! From 1 March you will find us at 12 Park Row, Leeds LS1 5HD instead of 4 Old Road, Leeds LS2 7AA."]
  ],
  ["H3", ["h2:New address", "Old address\t4 Old Road, Leeds LS2 7AA.", "New address\t12 Park Row, Leeds LS1 5HD."]],
  ["H4", ["Our new home! Goodbye 4 Old Road, Leeds LS2 7AA. Hello 12 Park Row, Leeds LS1 5HD."]],
  ["U1", ["Acme Plumbing is moving! From 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."]],
  ["U2", ["h2:Change of address", "4 Old Road, Leeds LS2 7AA is now 12 Park Row, Leeds LS1 5HD."]],
  ["U3", ["Our Leeds office is relocating from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD on 1 March."]],
  ["U4", ["h2:Relocation notice", "Moving from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."]],
  ["U5", ["Our new address is 12 Park Row, Leeds LS1 5HD (we were at 4 Old Road, Leeds LS2 7AA)."]],
  [
    "U6",
    [
      "h2:We've moved!",
      "Thank you to all our customers.",
      "Thirty years on, we needed more space.",
      "From 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."
    ]
  ],
  ["V1", ["h2:We've moved!", "We have moved from 4 Old Road, Leeds LS2 7AA to bigger premises on Park Row."]],
  [
    "V2",
    ["h2:We've moved!", "We have moved from 4 Old Road, Leeds LS2 7AA.", "Find us now at 12 Park Row, Leeds LS1 5HD."]
  ],
  ["V3", ["h2:We're moving", "On 1 March we move from 4 Old Road, Leeds LS2 7AA to 12 Park Row."]],
  ["V4", ["h2:We've moved!", "h3:Where to find us", "From 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."]],
  ["V6", ["h2:Change of address", "4 Old Road, Leeds LS2 7AA → 12 Park Row, Leeds LS1 5HD"]],
  ["V6b", ["h2:Change of address", "4 Old Road, Leeds LS2 7AA -> 12 Park Row, Leeds LS1 5HD"]],
  [
    "V7",
    [
      "h2:Acme Plumbing has moved",
      "Our old shop at 4 Old Road, Leeds LS2 7AA has closed. Visit us at 12 Park Row, Leeds LS1 5HD."
    ]
  ]
];

const FROM_TO = "From 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD.";
const STALE_HIDDEN_ELSEWHERE = [
  ["X1 from Unit", ["We have moved! From Unit 4, Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."], UNIT_OLD],
  [
    "X1b from No.",
    ["h2:We've moved!", "We have moved from No. 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."],
    UK
  ],
  [
    "X2 from a named building",
    ["h2:We've moved!", "We have moved from The Old Mill, 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."],
    UK
  ],
  [
    "X3 arrow to a unit",
    ["h2:Change of address", "Unit 4, Old Road, Leeds LS2 7AA \u2192 Unit 12, Park Row, Leeds LS1 5HD"],
    UNIT_BOTH
  ],
  [
    "X3b is now a unit",
    ["h2:Change of address", "Unit 4, Old Road, Leeds LS2 7AA is now Unit 12, Park Row, Leeds LS1 5HD."],
    UNIT_BOTH
  ],
  [
    "X4 we were at a unit",
    ["Our new address is 12 Park Row, Leeds LS1 5HD (we were at Unit 4, Old Road, Leeds LS2 7AA)."],
    UNIT_OLD
  ],
  ["X5 US suite", ["We've moved! From Suite 200, 400 Elm St, Austin, TX 78701 to 1200 Main St, Austin, TX 78702."], US],
  ["E1 officially", [`We've officially moved! ${FROM_TO}`], UK],
  [
    "E2 moving soon",
    ["h2:We're moving soon", "From 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD on 1 March."],
    UK
  ],
  ["E3 moved on a date", ["We moved on 1 March from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."], UK],
  ["E4 on the move", ["h2:We're on the move!", FROM_TO], UK],
  ["E4b moved premises", ["h2:We've moved premises!", FROM_TO], UK],
  ["E5 FAQ have you moved", ["h2:FAQ", "Have you moved?", `Yes - ${FROM_TO.toLowerCase()}`], UK],
  [
    "E6 FAQ did the business move",
    ["h2:FAQ", "h3:Did Acme Plumbing move?", "Yes, from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."],
    UK
  ],
  [
    "E7 FAQ moved recently",
    [
      "h3:Have you moved recently?",
      "Yes. In March we moved from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."
    ],
    UK
  ],
  ["E9 date first", ["From 1 March we're at 12 Park Row, Leeds LS1 5HD (we were at 4 Old Road, Leeds LS2 7AA)."], UK],
  [
    "E10 new location",
    ["h2:New location!", "We moved from Unit 4, Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."],
    UNIT_OLD
  ],
  [
    "L0de Alte Adresse",
    ["h2:Neue Adresse", "Alte Adresse: Altstraße 4, 44135 Dortmund.", "Neue Adresse: Parkstraße 12, 44137 Dortmund."],
    DE
  ],
  ["L1de", ["h2:Wir sind umgezogen!", "Von Altstraße 4, 44135 Dortmund nach Parkstraße 12, 44137 Dortmund."], DE],
  [
    "L1de one sentence",
    ["Wir sind von der Altstraße 4, 44135 Dortmund in die Parkstraße 12, 44137 Dortmund umgezogen."],
    DE
  ],
  [
    "L2de",
    [
      "h2:Wir ziehen um",
      "Ab 1. März finden Sie uns in der Parkstraße 12, 44137 Dortmund statt in der Altstraße 4, 44135 Dortmund."
    ],
    DE
  ],
  ["L3de vorher", ["h2:Neue Adresse", "Parkstraße 12, 44137 Dortmund (vorher Altstraße 4, 44135 Dortmund)."], DE],
  ["L1fr", ["h2:Nous avons déménagé !", "Du 4 rue Ancienne, 75011 Paris au 12 rue du Parc, 75002 Paris."], FR],
  [
    "L2fr",
    [
      "h2:Nouvelle adresse",
      "Depuis le 1er mars, nous ne sommes plus au 4 rue Ancienne, 75011 Paris mais au 12 rue du Parc, 75002 Paris."
    ],
    FR
  ],
  [
    "L3fr one sentence",
    ["Nous déménageons du 4 rue Ancienne, 75011 Paris au 12 rue du Parc, 75002 Paris le 1er mars."],
    FR
  ],
  ["L1es", ["h2:¡Nos hemos mudado!", "De Calle Vieja 4, 28005 Madrid a Calle del Parque 12, 28013 Madrid."], ES],
  [
    "L2es antes en",
    ["h2:Nueva dirección", "Calle del Parque 12, 28013 Madrid (antes en Calle Vieja 4, 28005 Madrid)."],
    ES
  ],
  ["L1nl", ["h2:Wij zijn verhuisd!", "Van Oudeweg 4, 1012 AB Amsterdam naar Parkweg 12, 1013 CD Amsterdam."], NL],
  [
    "L2nl in plaats van",
    [
      "h2:We verhuizen!",
      "Per 1 maart zitten we op Parkweg 12, 1013 CD Amsterdam in plaats van Oudeweg 4, 1012 AB Amsterdam."
    ],
    NL
  ],
  [
    "L3nl adres was",
    ["h2:Nieuw adres", "Ons adres was Oudeweg 4, 1012 AB Amsterdam en is nu Parkweg 12, 1013 CD Amsterdam."],
    NL
  ],
  ["L1it", ["h2:Ci siamo trasferiti!", "Da Via Vecchia 4, 20122 Milano a Via del Parco 12, 20121 Milano."], IT],
  [
    "L2it",
    ["h2:Nuova sede!", "Ci siamo spostati da Via Vecchia 4, 20122 Milano a Via del Parco 12, 20121 Milano."],
    IT
  ],
  [
    "E11 rebrand line that also moved",
    ["Acme Plumbing (formerly Smith Plumbing) moved from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."],
    UK
  ],
  [
    "L4es dejamos",
    [
      "h2:Nos hemos trasladado",
      "Dejamos Calle Vieja 4, 28005 Madrid. Ahora estamos en Calle del Parque 12, 28013 Madrid."
    ],
    ES
  ],
  [
    "E8 footer notice on every page",
    ["Plumbers in Leeds."],
    {
      ...UNIT_OLD,
      footer: "We've moved! From Unit 4, Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000."
    }
  ],
  ["L3it vecchio indirizzo", ["h2:Nuovo indirizzo", "Vecchio indirizzo: Via Vecchia 4, 20122 Milano."], IT],
  ["C1 building name before the old street", ["Previously: The Old Mill, 4 Old Road, Leeds LS2 7AA."], MILL],
  ["C1b same, markup without the building", ["Previously: The Old Mill, 4 Old Road, Leeds LS2 7AA."], UK],
  [
    "C2 no longer at",
    ["We are no longer at The Old Mill, 4 Old Road, Leeds LS2 7AA. Find us at 12 Park Row, Leeds LS1 5HD."],
    UK
  ],
  ["C3 old unit", ["Our old address was Unit 4, Old Road, Leeds LS2 7AA."], UNIT_BOTH],
  ["C4 US suite first", ["Formerly at Suite 200, 400 Elm St, Austin, TX 78701."], US],
  ["C5 en dash label", ["Old address \u2013 4 Old Road, Leeds LS2 7AA"], UK],
  ["C6 brackets", ["Old address (4 Old Road, Leeds LS2 7AA) closed in May."], UK],
  ["C7 previous premises", ["Previous premises: Old Mill Yard, 4 Old Road, Leeds LS2 7AA"], UK],
  ["S1 semicolon", ["We've moved; from 4 Old Road, Leeds LS2 7AA to 12 Park Row, Leeds LS1 5HD."], UK],
  ["S2 line breaks in one block", ["We've moved!\nFrom 4 Old Road\nLeeds LS2 7AA\nto 12 Park Row\nLeeds LS1 5HD"], UK],
  [
    "S3 definition list",
    ["h2:We've moved", "Old address", "4 Old Road, Leeds LS2 7AA", "New address", "12 Park Row, Leeds LS1 5HD"],
    UK
  ],
  [
    "S5 Old:/new: pair",
    ["h2:Change of address", "Old: 4 Old Road, Leeds LS2 7AA; new: 12 Park Row, Leeds LS1 5HD"],
    UK
  ],
  ["S6 we were at", ["We moved on 1 March; we were at 4 Old Road, Leeds LS2 7AA."], UK],
  [
    "B1 building named like the business",
    ["We've moved! From Victoria House, 4 Old Road, Leeds LS2 7AA to Victoria House, 12 Park Row, Leeds LS1 5HD."],
    VICTORIA
  ],
  [
    "B3 bare-brand node's old address printed with no notice",
    [`Victoria House Dental, ${VICTORIA.stale[2]}, Leeds LS2 7AA`],
    VICTORIA
  ],
  [
    "W-cy1 Welsh notice",
    ["Rydym wedi symud! O 4 Hen Heol, Caerdydd CF11 2BB i 12 Heol y Parc, Caerdydd CF10 1AA."],
    WELSH
  ],
  ["W-pl2 Polish", ["Dawniej: ul. Stara 4, 00-002 Warszawa."], POLISH],
  [
    "head office named Head Office",
    ["Our old address was 4 Old Road, Leeds LS2 7AA."],
    { ...UK, stale: ["Acme Plumbing Head Office", ...UK.stale.slice(1)] }
  ],
  ["county in the entered address", ["Family run since 1990."], COUNTY]
];

const OLD_PHONE_HIDDEN = [
  ["old number named as old", ["Our old number 0113 496 1111 no longer works."], {}],
  ["H5c", ["Our old number 0113 496 1111 no longer works."], { schema: MULTI_OLD_PHONE }],
  [
    "H5 (tel: link)",
    ["Our old number 0113 496 1111 no longer works."],
    { schema: MULTI_OLD_PHONE, phoneHrefs: ["+441134961111"] }
  ],
  ["V5", ["h2:New phone number", "Our number has changed from 0113 496 1111 to 0113 496 0000."], {}],
  ["V5b", ["h2:Our phone number has changed", "Please call 0113 496 0000 instead of 0113 496 1111."], {}],
  ["CP1 old number between commas", ["Our old number, 0113 496 1111, no longer works. Call 0113 496 0000."], {}],
  ["CP2 en dash label", ["Old number \u2013 0113 496 1111"], {}],
  ["CP3 previously, comma", ["Previously, you could reach us on 0113 496 1111."], {}]
];

const york = (...blocks) => ["Acme Plumbing York", "1 Stonegate, York YO1 8AA", ...blocks];
const quote =
  "We run moves from our York depot at 1 Stonegate, York YO1 8AA to anywhere in the UK. Call 0113 496 0000 for a quote.";
const removals = { brand: "Acme Removals", type: "MovingCompany" };
const BRANCH_KEPT = [
  ["M0 plain branch text", york("01904 000111"), {}],
  ["M1", ["York branch: Tel 01904 000111. In 2021 we moved to 1 Stonegate, York YO1 8AA."], {}],
  ["M2", york("01904 000111", "Burst pipe? No longer a worry."), {}],
  [
    "M3",
    [
      "Acme Removals York",
      "1 Stonegate, York YO1 8AA",
      "01904 000111",
      "We have moved over 5,000 families since 1990."
    ],
    removals
  ],
  [
    "M3 relocations",
    ["Acme Removals York", "1 Stonegate, York YO1 8AA", "01904 000111", "Office relocations and house moves."],
    removals
  ],
  [
    "N1",
    [
      "h2:Our new office is now open",
      "Find us two minutes' walk from York station at 1 Stonegate, York YO1 8AA.",
      "Tel 01904 000111"
    ],
    {}
  ],
  [
    "N1c",
    [
      "h2:Our York office is open",
      "Find us two minutes' walk from York station at 1 Stonegate, York YO1 8AA.",
      "Tel 01904 000111"
    ],
    {}
  ],
  [
    "N2",
    ["h2:Moving to a new home?", "Get a free quote from our York team at 1 Stonegate, York YO1 8AA, on 01904 000111"],
    removals
  ],
  [
    "N2c",
    ["h2:Moving house?", "Get a free quote from our York team at 1 Stonegate, York YO1 8AA, on 01904 000111"],
    removals
  ],
  ["N3", york("Say goodbye to blocked drains - call 01904 000111"), {}],
  ["N3c", york("Fix blocked drains fast - call 01904 000111"), {}],
  ["N4", york("Rather than wait for a callback, ring our York team on 01904 000111."), {}],
  ["N5", york("Boiler service was: £120, now £90 - book on 01904 000111"), {}],
  ["W0", ["h2:Moving house?", quote], { ...removals, yorkPhone: CENTRAL }],
  ["W1", ["h2:Is moving home stressful?", quote], { ...removals, yorkPhone: CENTRAL }],
  ["W2", ["h2:Your family is moving to York?", quote], { ...removals, yorkPhone: CENTRAL }],
  [
    "W3",
    [
      "We were at the Great Yorkshire Show this summer.",
      "Our showroom at 1 Stonegate, York YO1 8AA is now open late. Call 0113 496 0000."
    ],
    { yorkPhone: CENTRAL }
  ],
  [
    "K1 rules have changed",
    [
      "h2:Boiler rules have changed.",
      "Book a check with Acme Plumbing York.",
      "Our engineers work from 1 Stonegate, York YO1 8AA. Tel 01904 000111."
    ],
    {}
  ],
  [
    "K1c",
    [
      "h2:Boiler rules",
      "Book a check with Acme Plumbing York.",
      "Our engineers work from 1 Stonegate, York YO1 8AA. Tel 01904 000111."
    ],
    {}
  ],
  [
    "K2 opening hours have changed",
    [
      "h2:Our opening hours have changed!",
      "Mon-Fri 8am-6pm, Sat 9am-1pm.",
      "Click and collect from 1 Stonegate, York YO1 8AA. Tel 01904 000111."
    ],
    {}
  ],
  [
    "K3 prices have changed",
    ["h2:Prices have changed:", "Acme Plumbing York, 1 Stonegate, York YO1 8AA is now 10% cheaper. 01904 000111"],
    {}
  ],
  [
    "K3b what has changed",
    ["h3:What has changed?", "Our York branch at 1 Stonegate, York YO1 8AA is now 24/7. Call 01904 000111."],
    {}
  ],
  [
    "K4 new premises in York",
    [
      "h2:Our new premises in York",
      "Serving North Yorkshire from 1 Stonegate, York YO1 8AA since 2019. Call 01904 000111."
    ],
    {}
  ],
  [
    "K4b opening hours",
    ["h2:New premises in York", "Open from 8am, 1 Stonegate, York YO1 8AA, to 6pm. Tel 01904 000111."],
    {}
  ],
  [
    "K5 change of address checklist",
    [
      "h2:Change of address checklist",
      "Tell your bank, the DVLA and your GP.",
      "Our York crews run moves from 1 Stonegate, York YO1 8AA to anywhere in the UK. Call 01904 000111."
    ],
    removals
  ],
  [
    "K5b moving offices FAQ",
    [
      "h3:Are you moving offices?",
      "Our York team handles office moves from 1 Stonegate, York YO1 8AA. Call 01904 000111."
    ],
    removals
  ],
  ["K6 text our new number", ["h2:Text our new number", "York: 1 Stonegate, York YO1 8AA \u2192 01904 000111"], {}],
  [
    "K6b our new number",
    ["h2:Our new number", "Bookings: 0800 000 999", "York depot \u2192 1 Stonegate, York YO1 8AA, 01904 000111"],
    {}
  ],
  [
    "K7 in the newspapers",
    ["We were in 2 newspapers this year! Visit our York branch at 1 Stonegate, York YO1 8AA, 01904 000111."],
    {}
  ],
  ["P0", ["Acme Plumbing York (part of Acme since 2019), 1 Stonegate, York YO1 8AA. Tel 01904 000111."], {}],
  [
    "P1 formerly a brand",
    ["Acme Plumbing York (formerly Smith Plumbing), 1 Stonegate, York YO1 8AA. Tel 01904 000111."],
    {}
  ],
  [
    "P2 previously trading as",
    ["Acme Plumbing York, previously trading as Smith Plumbing: 1 Stonegate, York YO1 8AA, 01904 000111."],
    {}
  ],
  [
    "P3 used to be",
    ["Getting a plumber used to be hard - call our York team at 1 Stonegate, York YO1 8AA on 01904 000111."],
    {}
  ],
  [
    "P4 the former building",
    [
      "Find our York shop in the former Corn Exchange (formerly the Odeon), 1 Stonegate, York YO1 8AA. Tel 01904 000111."
    ],
    {}
  ],
  [
    "P5 French removals",
    ["Acme Removals York", "Déménagement de particuliers : 1 Stonegate, York YO1 8AA, 01904 000111."],
    removals
  ],
  [
    "P6 German former station",
    ["Unsere Filiale York im ehemaligen Bahnhof: 1 Stonegate, York YO1 8AA, Tel. 01904 000111."],
    {}
  ],
  ["W3c", ["Our showroom at 1 Stonegate, York YO1 8AA is now open late. Call 0113 496 0000."], { yorkPhone: CENTRAL }],
  [
    "D4 press 2 then a past word",
    york(
      "Voted No. 1 plumber in York. Call 01904 000111 and press 2. Formerly Smith Plumbing, we joined Acme in 2020."
    ),
    {}
  ],
  [
    "D4b Unit 3 then a past word",
    [
      "Acme Plumbing York",
      "Visit 1 Stonegate York YO1 8AA, call 01904 000111 or see Unit 3. Previously the Smith shop."
    ],
    {}
  ],
  ["No. 3 to No. 1", ["h2:We've moved!", "We moved from No. 3 to No. 1 Stonegate, York YO1 8AA. Tel 01904 000111"], {}],
  [
    "FAQ did the branch move",
    ["h3:Did Acme Plumbing York move?", "No. We are still at 1 Stonegate, York YO1 8AA. 01904 000111"],
    {}
  ],
  [
    "D2 another branch's notice, brand-and-town old side",
    [
      "h2:Our Bradford branch has moved!",
      "Bradford customers can still get help from Acme Plumbing York, 1 Stonegate, York YO1 8AA, until the new shop opens. Call 01904 000111."
    ],
    {}
  ],
  [
    "D2b from our York branch at",
    [
      "h2:Our Bradford branch has moved!",
      "Bradford customers can still get help from our York branch at 1 Stonegate, York YO1 8AA, until the new shop opens. Call 01904 000111."
    ],
    {}
  ],
  [
    "Have you moved? customer FAQ",
    [
      "h3:Have you moved?",
      "Call 01904 000111 to move your boiler plan. Our York team at 1 Stonegate, York YO1 8AA can help."
    ],
    {}
  ],
  [
    "D2 'Des' as a name",
    ["h2:Our Bradford team has moved!", "York customers: ask for Des 01904 000111 at 1 Stonegate, York YO1 8AA."],
    {}
  ],
  [
    "D2 'van' as a van",
    [
      "h2:We're on the move!",
      "Hire a van 1 day ahead from our depot: Acme Plumbing York, 1 Stonegate, York YO1 8AA, 01904 000111."
    ],
    {}
  ],
  [
    "'Da' as a name",
    ["h2:Bradford has moved!", "Da 1 Stonegate, York YO1 8AA crew is now in Bradford two days a week. 01904 000111"],
    {}
  ],
  [
    "Portuguese branch line",
    [
      "h2:Nos mudamos!",
      "Filial de York: atendimento da 1 Stonegate, York YO1 8AA a partir de segunda. Tel 01904 000111"
    ],
    {}
  ],
  [
    "Welsh 'De' (south)",
    ["h2:We've moved our Bradford office!", "Swyddfa De Efrog, 1 Stonegate, York YO1 8AA. 01904 000111"],
    {}
  ],
  [
    "accepted miss: a moved branch whose own page still shows its old address",
    york("01904 000111"),
    { yorkStale: true }
  ]
];

test("moving notices: stale head-office markup is flagged whatever the page text says", async () => {
  for (const [name, notice] of STALE_HIDDEN) assert.equal(await noticeSite(notice), 6, name);
  for (const [name, notice, business] of STALE_HIDDEN_ELSEWHERE)
    assert.equal(await noticeSite(notice, { business }), 6, name);
  for (const [name, notice, options] of OLD_PHONE_HIDDEN)
    assert.equal(await noticeSite(notice, { schema: OLD_PHONE, ...options }), 6, name);
});

test("moving notices: a branch's details are left alone whatever the page text says", async () => {
  for (const [name, blocks, options] of BRANCH_KEPT) assert.equal(await branchSite(blocks, options), 0, name);
});

test("store locator lists: the head-office entry is the one checked", async () => {
  const list = (...items) => ({
    "@type": "ItemList",
    itemListElement: items.map((item, index) => ({ "@type": "ListItem", position: index + 1, item }))
  });
  const leeds = node("Acme Plumbing Leeds", CENTRAL, "12 Park Row", "LS1 5HD", "Plumber", "Leeds");
  const staleLeeds = node("Acme Plumbing Leeds", CENTRAL, "4 Old Road", "LS2 7AA", "Plumber", "Leeds");
  const yorkC = node("Acme Plumbing York", CENTRAL, "1 Stonegate", "YO1 8AA", "Plumber", "York");
  const bradfordC = node("Acme Plumbing Bradford", CENTRAL, "9 Market Street", "BD1 1AA", "Plumber", "Bradford");
  const run = async (markup, business = BUSINESS, footer = "12 Park Row, Leeds LS1 5HD. 0113 496 0000") => {
    const audit = await buildLocalSeoAudit(
      {
        url: "https://acme.example/",
        pages: ["/", "/contact", "/about"].map((path) => ({
          url: `https://acme.example${path}`,
          ...(path === "/contact" ? { localSchema: localBusinessSchema(schemaNodes([JSON.stringify(markup)])) } : {}),
          rendered: rendered(["Welcome.", footer], { schemaTypes: [] })
        }))
      },
      business
    );
    return audit.siteChecks.schema.napMismatches.map((row) => row.address?.markup || row.phone?.markup);
  };
  assert.deepEqual(await run(list(yorkC, leeds, bradfordC)), [], "R1: one booking number on every entry");
  assert.deepEqual(
    await run(list(yorkC, staleLeeds, bradfordC)),
    ["4 Old Road, LS2 7AA"],
    "R3: stale head office, York first"
  );
  assert.deepEqual(
    await run(list(staleLeeds, yorkC, bradfordC)),
    ["4 Old Road, LS2 7AA"],
    "R3b: stale head office first"
  );
  const south = node(
    "Acme Plumbing Leeds South",
    "+44 113 496 5555",
    "7 Dewsbury Road",
    "LS11 5AA",
    "Plumber",
    "Leeds"
  );
  const north = node("Acme Plumbing Leeds North", CENTRAL, "12 Park Row", "LS1 5HD", "Plumber", "Leeds");
  const yorkOwn = node("Acme Plumbing York", "+44 1904 000111", "1 Stonegate", "YO1 8AA", "Plumber", "York");
  assert.deepEqual(await run(list(north, south, yorkOwn)), [], "Q2: a second branch in the same town");
  const yorkRoad = { ...BUSINESS, address: "12 York Road, Leeds LS9 7AA" };
  assert.deepEqual(
    await run(
      list(node("Acme Plumbing Leeds", CENTRAL, "12 York Road", "LS9 7AA", "Plumber", "Leeds"), yorkOwn),
      yorkRoad,
      "12 York Road, Leeds LS9 7AA. 0113 496 0000"
    ),
    [],
    "Q4: a York branch for a business on York Road"
  );
  const highStreet = { ...BUSINESS, phone: "", address: "112 High Street, Leeds" };
  const flagged = await run(
    list(
      node("Acme Plumbing York", "", "12 High Street", "YO1 8AA", "Plumber", "York"),
      node("Acme Plumbing Leeds", "", "112 High Street", "LS1 5HD", "Plumber", "Leeds")
    ),
    highStreet,
    "112 High Street, Leeds. 0113 496 0000"
  );
  assert.ok(!flagged.some((value) => /12 High Street, YO1/.test(value)), "R4: 12 High Street is not 112 High Street");
  const free = "+44 800 000 0000";
  const franchise = { ...BUSINESS, phone: "0800 000 0000" };
  const freeFooter = "12 Park Row, Leeds LS1 5HD. 0800 000 0000";
  const fYork = node("Acme Plumbing York", free, "1 Stonegate", "YO1 8AA", "Plumber", "York");
  const fLeeds = node("Acme Plumbing Leeds", free, "12 Park Row", "LS1 5HD", "Plumber", "Leeds");
  const fStale = node("Acme Plumbing Leeds", free, "4 Old Road", "LS2 7AA", "Plumber", "Leeds");
  const fSouth = node("Acme Plumbing Leeds South", free, "7 Dewsbury Road", "LS11 5AA", "Plumber", "Leeds");
  assert.deepEqual(
    await run(list(fYork, fLeeds, fSouth), franchise, freeFooter),
    [],
    "F0: one 0800 number, correct HQ"
  );
  assert.deepEqual(
    await run(list(fSouth, fStale, fYork), franchise, freeFooter),
    ["4 Old Road, LS2 7AA"],
    "F1: one 0800 number, stale HQ, Leeds South first"
  );
  assert.deepEqual(
    await run(list(fStale, fSouth, fYork), franchise, freeFooter),
    ["4 Old Road, LS2 7AA"],
    "F2: one 0800 number, stale HQ first"
  );
  assert.deepEqual(
    await run(
      list(
        node("Leeds - Acme Plumbing", CENTRAL, "12 Park Row", "LS1 5HD", "Plumber", "Leeds"),
        node("York - Acme Plumbing", "+44 1904 000111", "1 Stonegate", "YO1 8AA", "Plumber", "York")
      )
    ),
    [],
    "entries named 'Place - Brand' are read like 'Brand Place'"
  );
  const franchisee = node("Acme Plumbing Leeds", free, "30 Kirkstall Road", "LS3 1AA", "Plumber", "Leeds");
  const staleAt = (name, postcode = "LS2 7AA") => node(name, free, "4 Old Road", postcode, "Plumber", "Leeds");
  assert.deepEqual(
    await run(list(staleAt("Acme Plumbing"), franchisee, fYork), franchise, freeFooter),
    ["4 Old Road, LS2 7AA"],
    "sweep 60 F1: a brand-only head office entry beats a franchisee named for the town"
  );
  assert.deepEqual(
    await run(list(staleAt("Acme Plumbing Head Office"), franchisee, fYork), franchise, freeFooter),
    ["4 Old Road, LS2 7AA"],
    "sweep 60 F2: a Head Office entry beats a franchisee named for the town"
  );
  const harrogate = { ...franchise, address: "12 Park Row, Harrogate HG1 1AA" };
  assert.deepEqual(
    await run(
      list(staleAt("Acme Plumbing Head Office", "HG2 7AA"), fYork, franchisee),
      harrogate,
      "12 Park Row, Harrogate HG1 1AA. 0800 000 0000"
    ),
    ["4 Old Road, HG2 7AA"],
    "sweep 60 F4: a Head Office entry in another town than the branches"
  );
  const leedsWest = node("Acme Plumbing Leeds West", free, "7 Kirkstall Road", "LS4 2AA", "Plumber", "Leeds");
  assert.deepEqual(
    await run(
      list(staleAt("Acme Plumbing Leeds"), leedsWest, fYork),
      { ...franchise, address: "12 Park Row, Leeds, West Yorkshire LS1 5HD" },
      "12 Park Row, Leeds, West Yorkshire LS1 5HD. 0800 000 0000"
    ),
    ["4 Old Road, LS2 7AA"],
    "sweep 60 F5: a county in the entered address doesn't make Leeds West the head office"
  );
  assert.deepEqual(
    await run(list(staleAt("Acme Plumbing Leeds"), leedsWest, fYork), franchise, freeFooter),
    ["4 Old Road, LS2 7AA"],
    "sweep 60 F5b: same without the county"
  );
  assert.deepEqual(
    await run(
      list(node("Acme Plumbing", free, "12 Park Row", "", "Plumber", "Leeds"), franchisee, fYork),
      franchise,
      freeFooter
    ),
    [],
    "sweep 60 F7: a correct head office without a postcode, beside a franchisee"
  );
});

test("entries named for no branch of the brand are excused only by a site-wide address", async () => {
  const other = graph(node("Smith Holdings", "+44 113 496 7777", "4 Old Road", "LS2 7AA"));
  const everywhere = { ...UK, footer: `${UK.footer} Registered office: Smith Holdings, 4 Old Road, Leeds LS2 7AA.` };
  assert.equal(
    await noticeSite(["Family run since 1990."], { schema: other, business: everywhere }),
    0,
    "a registered office printed in the footer of every page"
  );
  assert.equal(
    await noticeSite(["Registered office: Smith Holdings, 4 Old Road, Leeds LS2 7AA."], { schema: other }),
    6,
    "the same address on one page only"
  );
  const unnamed = graph({
    "@type": "Plumber",
    telephone: "+44 113 496 1111",
    address: { streetAddress: "12 Park Row", postalCode: "LS1 5HD" }
  });
  assert.equal(
    await noticeSite(["Family run since 1990."], { schema: unnamed }),
    6,
    "an unnamed entry at the entered address is the business, so its old phone is flagged"
  );
  const merchant = graph(
    node("Acme Plumbing & Heating Merchants", "+44 1904 222444", "2 Foss Islands Road", "YO31 7UL")
  );
  assert.equal(
    await noticeSite(["Family run since 1990."], { schema: merchant }),
    6,
    "on a one-location site a name that starts with the brand is the business itself"
  );
  const correct = graph(node("Acme Plumbing", "+44 113 496 0000", "12 Park Row", "LS1 5HD"));
  assert.equal(
    await noticeSite(["Family run since 1990."], {
      schema: correct,
      business: { ...UK, address: "12 Park Row, Leeds", footer: "Acme Plumbing, 12 Park Row, Leeds. 0113 496 0000" }
    }),
    0,
    "an entered address without a postcode doesn't make the markup's postcode wrong"
  );
  assert.equal(
    await noticeSite(["Family run since 1990."], { business: { ...UK, address: "12 Park Row, Leeds" } }),
    6,
    "without a postcode, a different house number is still flagged"
  );
  const branchOnly = graph(node("Acme Plumbing York", "+44 1904 999999", "4 Old Lane", "YO1 7ZZ"));
  assert.equal(
    await noticeSite(["Family run since 1990."], { schema: branchOnly }),
    6,
    "on a one-location site a brand + place name is the business itself, so it is checked"
  );
});

test("sweep 61: the head office is told apart from branches by name, town and how many places the site marks up", async () => {
  const node = (name, telephone, streetAddress, postalCode, addressLocality = "", type = "Plumber") => ({
    "@type": type,
    ...(name ? { name } : {}),
    ...(telephone ? { telephone } : {}),
    address: {
      "@type": "PostalAddress",
      streetAddress,
      ...(postalCode ? { postalCode } : {}),
      ...(addressLocality ? { addressLocality } : {})
    }
  });
  const schema = (json) => localBusinessSchema(schemaNodes([JSON.stringify(json)]));
  const graph = (...nodes) => ({ "@context": "https://schema.org", "@graph": nodes });
  const list = (...items) => ({
    "@context": "https://schema.org",
    "@type": "ItemList",
    itemListElement: items.map((item, i) => ({ "@type": "ListItem", position: i + 1, item }))
  });
  const rendered = (text) => ({ headings: [], h1s: [], bodyText: text, schemaTypes: ["Plumber"] });
  const PATHS = ["/", "/services", "/about", "/contact", "/york", "/blog"];
  async function site(biz, markupFor, { footer = biz.footer, textFor = () => "" } = {}) {
    const pages = PATHS.map((p) => {
      const m = markupFor(p);
      return {
        url: `https://acme.example${p}`,
        ...(m ? { localSchema: schema(m) } : {}),
        rendered: rendered(`Welcome. ${textFor(p)} ${footer}`.trim())
      };
    });
    const audit = await buildLocalSeoAudit({ url: "https://acme.example/", pages }, biz);
    const rows = audit.siteChecks.schema.napMismatches;
    return `${rows.length}${rows.length ? " " + [...new Set(rows.map((r) => [r.phone && "ph " + r.phone.markup, r.address && "ad " + r.address.markup].filter(Boolean).join("+")))].join("|") : ""}`;
  }
  const T = async (key, label, biz, markupFor, want, opts) => {
    const got = await site(biz, markupFor, opts);
    const count = Number(String(got).split(" ")[0]);
    if (want === "0 or 1") assert.ok(count <= 1, `${key} ${label}: ${got}`);
    else assert.equal(count, Number(String(want).split(" ")[0]), `${key} ${label}: ${got}`);
  };
  const every = (n) => () => n;

  const UK = {
    businessName: "Acme Plumbing",
    phone: "0113 496 0000",
    address: "12 Park Row, Leeds LS1 5HD",
    footer: "Acme Plumbing, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000."
  };
  const OLDPH = "+44 113 496 1111";
  const ok = (name, ph = OLDPH) => node(name, ph, "12 Park Row", "LS1 5HD", "Leeds");

  for (const [k, name, biz] of [
    ["T0", "Acme Plumbing (control: bare brand)"],
    ["T1", "Acme Plumbing Services"],
    ["T2", "Acme Plumbing & Heating Services"],
    ["T3", "Acme Plumbing UK"],
    ["T4", "Acme Plumbing Ltd"],
    ["T5", "The Acme Plumbing Company"],
    ["T6", "Acme Plumbing & Heating", { ...UK, businessName: "Acme" }],
    ["T7", "Acme Plumbing (Leeds) Limited", { ...UK, businessName: "Acme Plumbing Ltd" }],
    ["T8", "Acme Plumbing North"],
    ["T9", "Acme Express", { ...UK, businessName: "Acme" }],
    ["T10", "Acme Plumbing Group"],
    ["T11", "Acme Plumbing of Leeds"],
    ["T12", "Acme Plumbing in Leeds"],
    ["T13", "Acme Plumbing & Heating Ltd"],
    ["T14", "Acme Plumbing and Heating Engineers"],
    [
      "T15",
      "Acme Dental Practice",
      { ...UK, businessName: "Acme Dental", footer: "Acme Dental, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000." }
    ],
    ["T16", "Acme Plumbers", null]
  ])
    await T(
      k,
      `single site, markup name '${name.replace(/ \(.*/, name.includes("(Leeds)") ? " (Leeds) Limited" : "")}'${biz ? ` entered '${biz.businessName}'` : ""}, stale phone`,
      biz || UK,
      every(graph(ok(name.replace(/ \(control.*/, "")))),
      6
    );
  await T(
    "TA1",
    "single site 'Acme Plumbing Services', stale address 4 Old Road LS2 7AA (not printed)",
    UK,
    every(graph(node("Acme Plumbing Services", "+44 113 496 0000", "4 Old Road", "LS2 7AA", "Leeds"))),
    6
  );

  const A = (k, label, address, town, phone) =>
    T(
      k,
      label,
      { businessName: "Acme Plumbing", phone, address, footer: `Acme Plumbing, ${address}. ${phone}` },
      every(graph(node(`Acme Plumbing ${town}`, "+1 999 555 0199", address.match(/^\d+ \S+ \S+/)[0], "", town))),
      6
    );
  await A(
    "A1",
    "US '1200 Main St, Austin, TX 78702' + 'Acme Plumbing Austin' (control)",
    "1200 Main St, Austin, TX 78702",
    "Austin",
    "(512) 555-0100"
  );
  await A(
    "A2",
    "US '1200 Main St, Austin TX 78702' (no comma before state)",
    "1200 Main St, Austin TX 78702",
    "Austin",
    "(512) 555-0100"
  );
  await A(
    "A3",
    "US '1200 Main St Austin TX 78702' (no comma)",
    "1200 Main St Austin TX 78702",
    "Austin",
    "(512) 555-0100"
  );
  await A("A4", "AU '12 George St, Sydney NSW 2000'", "12 George St, Sydney NSW 2000", "Sydney", "(02) 9999 0000");
  await A(
    "A5",
    "CA '100 King St W, Toronto ON M5H 1A1'",
    "100 King St W, Toronto ON M5H 1A1",
    "Toronto",
    "(416) 555-0100"
  );
  await A("A6", "UK '12 Park Row Leeds LS1 5HD' (no comma)", "12 Park Row Leeds LS1 5HD", "Leeds", "0113 496 0000");
  await A(
    "A7",
    "UK '12 Park Row, Leeds West Yorkshire LS1 5HD' (county, no comma)",
    "12 Park Row, Leeds West Yorkshire LS1 5HD",
    "Leeds",
    "0113 496 0000"
  );
  await A(
    "A8",
    "IE '12 Main Street, Dublin 2, D02 X285'",
    "12 Main Street, Dublin 2, D02 X285",
    "Dublin",
    "01 555 0100"
  );
  await A(
    "A9",
    "US '1200 Main St, Suite 4, Austin, TX 78702' + 'Acme Plumbing Austin TX'",
    "1200 Main St, Suite 4, Austin, TX 78702",
    "Austin TX",
    "(512) 555-0100"
  );

  const PL = {
    businessName: "Hydraulik Nowak",
    phone: "12 123 45 67",
    address: "ul. Floriańska 12, 31-019 Kraków",
    footer: "Hydraulik Nowak, ul. Floriańska 12, 31-019 Kraków. Tel. 12 123 45 67"
  };
  await T(
    "X1",
    "PL entered town 'Kraków', markup 'Hydraulik Nowak Kraków' stale phone (control)",
    PL,
    every(graph(node("Hydraulik Nowak Kraków", "+48 12 999 99 99", "ul. Floriańska 12", "31-019", "Kraków"))),
    6
  );
  await T(
    "X2",
    "PL entered 'Kraków', markup 'Hydraulik Nowak Krakow' (no accent) stale phone",
    PL,
    every(graph(node("Hydraulik Nowak Krakow", "+48 12 999 99 99", "ul. Floriańska 12", "31-019", "Krakow"))),
    6
  );
  const CH = {
    businessName: "Acme Sanitär",
    phone: "044 123 45 67",
    address: "Bahnhofstrasse 1, 8001 Zürich",
    footer: "Acme Sanitär, Bahnhofstrasse 1, 8001 Zürich. 044 123 45 67"
  };
  await T(
    "X3",
    "CH entered 'Zürich', markup 'Acme Sanitär Zurich' stale phone",
    CH,
    every(graph(node("Acme Sanitär Zurich", "+41 44 999 99 99", "Bahnhofstrasse 1", "8001", "Zurich"))),
    6
  );
  await T(
    "X4",
    "CH entered brand 'Acme Sanitär', markup 'Acme Sanitaer' (ae) stale phone",
    CH,
    every(graph(node("Acme Sanitaer", "+41 44 999 99 99", "Bahnhofstrasse 1", "8001", "Zürich"))),
    6
  );
  const QC = {
    businessName: "Plomberie Lefèvre",
    phone: "514 555 0100",
    address: "100 rue Sainte-Catherine, Montréal QC H2X 1L4",
    footer: "Plomberie Lefèvre, 100 rue Sainte-Catherine, Montréal QC H2X 1L4. 514 555 0100"
  };
  await T(
    "X5",
    "QC entered 'Plomberie Lefèvre', markup 'Plomberie Lefevre Montreal' stale phone",
    QC,
    every(
      graph(node("Plomberie Lefevre Montreal", "+1 514 555 0199", "100 rue Sainte-Catherine", "H2X 1L4", "Montreal"))
    ),
    6
  );
  await T(
    "X6",
    "QC markup 'Plomberie Lefèvre Montréal' (same accents) stale phone",
    QC,
    every(
      graph(node("Plomberie Lefèvre Montréal", "+1 514 555 0199", "100 rue Sainte-Catherine", "H2X 1L4", "Montréal"))
    ),
    6
  );
  const JP = {
    businessName: "山田歯科",
    phone: "03-1234-5678",
    address: "東京都千代田区丸の内1-1-1",
    footer: "山田歯科 東京都千代田区丸の内1-1-1 03-1234-5678"
  };
  await T(
    "X7",
    "JP non-Latin brand, markup bare '山田歯科' stale phone",
    JP,
    every(graph(node("山田歯科", "+81 3-9999-9999", "丸の内1-1-1", "100-0005", "千代田区", "Dentist"))),
    6
  );
  await T(
    "X8",
    "JP branch '山田歯科 新宿院' on /york only, own address/phone",
    JP,
    (p) =>
      p === "/"
        ? graph(node("山田歯科", "+81 3-1234-5678", "丸の内1-1-1", "", "千代田区", "Dentist"))
        : p === "/york"
          ? graph(node("山田歯科 新宿院", "+81 3-5555-5555", "新宿3-3-3", "160-0022", "新宿区", "Dentist"))
          : null,
    0
  );

  const YD = {
    businessName: "York Dental",
    phone: "01904 000111",
    address: "1 Stonegate, York YO1 8AA",
    footer: "York Dental, 1 Stonegate, York YO1 8AA. 01904 000111"
  };
  await T(
    "Y1",
    "'York Dental' bare, stale phone",
    YD,
    every(graph(node("York Dental", "+44 1904 999999", "1 Stonegate", "YO1 8AA", "York", "Dentist"))),
    6
  );
  await T(
    "Y2",
    "'York Dental Harrogate' real branch on /york page only",
    YD,
    (p) =>
      p === "/york"
        ? graph(node("York Dental Harrogate", "+44 1423 000222", "5 Parliament St", "HG1 2QU", "Harrogate", "Dentist"))
        : graph(node("York Dental", "+44 1904 000111", "1 Stonegate", "YO1 8AA", "York", "Dentist")),
    0
  );
  await T(
    "Y3",
    "'York Dental York' stale phone",
    YD,
    every(graph(node("York Dental York", "+44 1904 999999", "1 Stonegate", "YO1 8AA", "York", "Dentist"))),
    6
  );
  const LG = {
    businessName: "London Grill",
    phone: "0161 000 0000",
    address: "5 Deansgate, Manchester M3 2AA",
    footer: "London Grill, 5 Deansgate, Manchester M3 2AA. 0161 000 0000"
  };
  await T(
    "Y4",
    "'London Grill' in Manchester, markup 'London Grill Manchester' stale phone",
    LG,
    every(
      graph(node("London Grill Manchester", "+44 161 999 9999", "5 Deansgate", "M3 2AA", "Manchester", "Restaurant"))
    ),
    6
  );
  await T(
    "Y5",
    "'London Grill' entered, markup 'The London Grill' (The) stale phone",
    LG,
    every(graph(node("The London Grill", "+44 161 999 9999", "5 Deansgate", "M3 2AA", "Manchester", "Restaurant"))),
    6
  );
  await T(
    "Y6",
    "entered 'Leeds Plumbing Co', markup 'Leeds Plumbing Company Limited' stale phone",
    { ...UK, businessName: "Leeds Plumbing Co" },
    every(graph(ok("Leeds Plumbing Company Limited"))),
    6
  );

  const YK = {
    businessName: "Acme Plumbing",
    phone: "01904 000111",
    address: "1 Stonegate, York YO1 8AA",
    footer: "Acme Plumbing, 1 Stonegate, York YO1 8AA. 01904 000111"
  };
  await T(
    "M1",
    "moved Leeds->York, single site; markup on every page 'Acme Plumbing Leeds' 12 Park Row LS1 5HD +44 113 496 0000 (old)",
    YK,
    every(graph(node("Acme Plumbing Leeds", "+44 113 496 0000", "12 Park Row", "LS1 5HD", "Leeds"))),
    6
  );
  await T(
    "M2",
    "same, markup name 'Acme Plumbing - Leeds' on home only",
    YK,
    (p) =>
      p === "/" ? graph(node("Acme Plumbing - Leeds", "+44 113 496 0000", "12 Park Row", "LS1 5HD", "Leeds")) : null,
    1
  );
  await T(
    "M3",
    "control: real HQ in York + 'Acme Plumbing Leeds' branch on /york (no move)",
    YK,
    (p) =>
      p === "/york"
        ? graph(node("Acme Plumbing Leeds", "+44 113 496 0000", "12 Park Row", "LS1 5HD", "Leeds"))
        : graph(node("Acme Plumbing", "+44 1904 000111", "1 Stonegate", "YO1 8AA", "York")),
    0
  );
  await T(
    "M4",
    "closed former HQ still listed: home graph 'Acme Plumbing' (correct) + 'Acme Plumbing Bradford' (closed) [accepted miss]",
    UK,
    every(
      graph(
        ok("Acme Plumbing", "+44 113 496 0000"),
        node("Acme Plumbing Bradford", "+44 1274 000222", "9 Market Street", "BD1 1AA", "Bradford")
      )
    ),
    "0 (accepted)"
  );

  const NEW = {
    ...UK,
    businessName: "Northern Plumbing",
    footer: "Northern Plumbing, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000."
  };
  await T(
    "R1",
    "renamed Acme->Northern; markup 'Acme Plumbing' correct address, stale phone",
    NEW,
    every(graph(ok("Acme Plumbing"))),
    6
  );
  await T(
    "R2",
    "renamed; markup 'Acme Plumbing' stale address 4 Old Road (not printed), correct phone",
    NEW,
    every(graph(node("Acme Plumbing", "+44 113 496 0000", "4 Old Road", "LS2 7AA", "Leeds"))),
    6
  );
  await T(
    "R3",
    "renamed; markup 'Acme Plumbing', all NAP correct (name only differs)",
    NEW,
    every(graph(ok("Acme Plumbing", "+44 113 496 0000"))),
    "0 (name not checked)"
  );
  await T(
    "R4",
    "renamed to longer 'Acme Plumbing & Gas Engineers' in markup; entered still 'Acme Plumbing'; stale phone",
    UK,
    every(graph(ok("Acme Plumbing & Gas Engineers"))),
    6
  );

  const EL = { ...UK, businessName: "Acme Plumbing Leeds" };
  const hq = node("Acme Plumbing", "+44 113 496 0000", "12 Park Row", "LS1 5HD", "Leeds");
  const yorkN = node("Acme Plumbing York", "+44 1904 000111", "1 Stonegate", "YO1 8AA", "York");
  await T(
    "E1",
    "entered 'Acme Plumbing Leeds'; HQ 'Acme Plumbing' everywhere, branch 'Acme Plumbing York' on /york (its page prints it)",
    EL,
    (p) => (p === "/york" ? graph(yorkN) : graph(hq)),
    0,
    { textFor: (p) => (p === "/york" ? "Acme Plumbing York, 1 Stonegate, York YO1 8AA. 01904 000111" : "") }
  );
  await T(
    "E1c",
    "control: same site entered 'Acme Plumbing'",
    UK,
    (p) => (p === "/york" ? graph(yorkN) : graph(hq)),
    0,
    { textFor: (p) => (p === "/york" ? "Acme Plumbing York, 1 Stonegate, York YO1 8AA. 01904 000111" : "") }
  );
  await T(
    "E2",
    "entered 'Acme Plumbing - Leeds'; same site",
    { ...UK, businessName: "Acme Plumbing - Leeds" },
    (p) => (p === "/york" ? graph(yorkN) : graph(hq)),
    0,
    { textFor: (p) => (p === "/york" ? "Acme Plumbing York, 1 Stonegate, York YO1 8AA. 01904 000111" : "") }
  );
  await T(
    "E3",
    "entered 'Acme Plumbing Leeds'; home graph lists HQ + York + Bradford branches",
    EL,
    every(
      graph(hq, yorkN, node("Acme Plumbing Bradford", "+44 1274 000222", "9 Market Street", "BD1 1AA", "Bradford"))
    ),
    0
  );

  await T(
    "C1",
    "unbranded 'Head Office' node, address copied from York branch; contact page lists every branch",
    UK,
    (p) => (p === "/" ? graph(node("Head Office", "+44 113 496 0000", "1 Stonegate", "YO1 8AA", "York")) : null),
    1,
    {
      textFor: (p) =>
        p === "/contact"
          ? "Leeds: 12 Park Row, Leeds LS1 5HD. York: 1 Stonegate, York YO1 8AA. Bradford: 9 Market Street, Bradford BD1 1AA."
          : ""
    }
  );
  await T(
    "C2",
    "unbranded 'Leeds office' node, stale address 4 Old Road printed on contact page under 'Branches'",
    UK,
    (p) => (p === "/" ? graph(node("Leeds office", "+44 113 496 0000", "4 Old Road", "LS2 7AA", "Leeds")) : null),
    "0 or 1",
    { textFor: (p) => (p === "/contact" ? "Branches: 4 Old Road, Leeds LS2 7AA. 1 Stonegate, York YO1 8AA." : "") }
  );
  await T(
    "C3",
    "no-name node, stale phone, correct address",
    UK,
    every(graph(node("", OLDPH, "12 Park Row", "LS1 5HD", "Leeds"))),
    6
  );

  const IMG = { ...UK, footer: "" };
  await T(
    "I1",
    "NAP only in footer image; markup bare brand correct",
    IMG,
    every(graph(ok("Acme Plumbing", "+44 113 496 0000"))),
    0
  );
  await T(
    "I2",
    "NAP only in footer image; unbranded 'Plumber' node, correct NAP, postcode with no space",
    IMG,
    every(graph(node("Plumbers Leeds", "+441134960000", "12 Park Row", "LS15HD", "Leeds"))),
    0
  );
  await T(
    "I3",
    "NAP only in image; unbranded node with stale address (not printed)",
    IMG,
    every(graph(node("Plumbers Leeds", "+44 113 496 0000", "4 Old Road", "LS2 7AA", "Leeds"))),
    6
  );

  const br = (i) =>
    node(
      `Acme Plumbing Town${String.fromCharCode(65 + i)}`,
      `+44 1${i}00 000${i}00`,
      `${i + 1} High Street`,
      `AB${i} 1AA`,
      `Town${String.fromCharCode(65 + i)}`
    );
  await T(
    "L1",
    "home graph: 7 branches then bare-brand HQ (8th node) with stale phone",
    UK,
    (p) => (p === "/" ? graph(...[0, 1, 2, 3, 4, 5, 6].map(br), ok("Acme Plumbing")) : null),
    1
  );
  await T(
    "L2",
    "home graph: bare-brand HQ (1st) with stale phone, then 7 branches",
    UK,
    (p) => (p === "/" ? graph(ok("Acme Plumbing"), ...[0, 1, 2, 3, 4, 5, 6].map(br)) : null),
    1
  );
  const MK = node("Acme Plumbing", "+44 1908 000000", "1 Franchise Way", "MK9 1AA", "Milton Keynes");
  await T(
    "L3",
    "franchisee site, entered 'Acme Plumbing Leeds'; graph has franchisor node 'Acme Plumbing' (MK national HQ) + own 'Acme Plumbing Leeds'",
    EL,
    every(graph(MK, node("Acme Plumbing Leeds", "+44 113 496 0000", "12 Park Row", "LS1 5HD", "Leeds"))),
    "0 (franchisor)"
  );
  await T(
    "L4",
    "franchisee site, entered 'Acme Plumbing' (brand only); franchisor 'Acme Plumbing' MK node + own 'Acme Plumbing Leeds'",
    UK,
    every(graph(MK, node("Acme Plumbing Leeds", "+44 113 496 0000", "12 Park Row", "LS1 5HD", "Leeds"))),
    "0 (franchisor)"
  );
  await T(
    "L5",
    "own store list on /contact: 'Acme Plumbing Leeds' (HQ stale phone) + York + Bradford, no bare-brand entry",
    UK,
    (p) =>
      p === "/contact"
        ? list(
            node("Acme Plumbing Leeds", OLDPH, "12 Park Row", "LS1 5HD", "Leeds"),
            yorkN,
            node("Acme Plumbing Bradford", "+44 1274 000222", "9 Market Street", "BD1 1AA", "Bradford")
          )
        : null,
    1,
    { textFor: (p) => (p === "/contact" ? "York 01904 000111. Bradford 01274 000222." : "") }
  );
});

test("sweep 61 D3: 1,000 pages that each mark up six unbranded businesses stay well inside the audit's CPU budget", async () => {
  const filler = (i) =>
    Array.from({ length: 700 }, (_, k) => `word${(i * 31 + k) % 997}`)
      .join(" ")
      .slice(0, 5900);
  const pages = Array.from({ length: 1000 }, (_, i) => ({
    url: `https://acme.example/p${i}`,
    localSchema: graph(
      ...Array.from({ length: 6 }, (_, k) =>
        node(
          `Supplier ${i}-${k}`,
          `+44 1${String(i).padStart(3, "0")} ${k}00000`,
          `${i + k + 3} Mill Lane`,
          `BD${k} ${i % 9}ZZ`
        )
      )
    ),
    rendered: rendered([`${filler(i)} ${UK.footer}`], { schemaTypes: ["Plumber"] })
  }));
  const started = performance.now();
  const audit = await buildLocalSeoAudit({ url: "https://acme.example/", pages }, BUSINESS);
  const took = performance.now() - started;
  assert.equal(audit.siteChecks.schema.napMismatches.length, 20);
  assert.ok(took < 8000, `${Math.round(took)} ms`);
});

test("sweep 62: branches marked up alone, towns inside the entered address, many locations and postcode shapes", async () => {
  const node = (name, telephone, streetAddress, postalCode, addressLocality = "", type = "Plumber") => ({
    "@type": type,
    ...(name ? { name } : {}),
    ...(telephone ? { telephone } : {}),
    address: {
      "@type": "PostalAddress",
      streetAddress,
      ...(postalCode ? { postalCode } : {}),
      ...(addressLocality ? { addressLocality } : {})
    }
  });
  const schema = (json) => localBusinessSchema(schemaNodes([JSON.stringify(json)]));
  const graph = (...nodes) => ({ "@context": "https://schema.org", "@graph": nodes });
  const one = (n) => ({ "@context": "https://schema.org", ...n });
  const rendered = (text) => ({ headings: [], h1s: [], bodyText: text, schemaTypes: ["Plumber"] });
  const PATHS = ["/", "/services", "/about", "/contact", "/york", "/blog"];
  async function site(biz, markupFor, { footer = biz.footer, textFor = () => "", paths = PATHS } = {}) {
    const pages = paths.map((p) => {
      const m = markupFor(p);
      return {
        url: `https://acme.example${p}`,
        ...(m ? { localSchema: schema(m) } : {}),
        rendered: rendered(`Welcome. ${textFor(p)} ${footer}`.trim())
      };
    });
    const audit = await buildLocalSeoAudit({ url: "https://acme.example/", pages }, biz);
    const rows = audit.siteChecks.schema.napMismatches;
    return `${rows.length} ${rows.map((r) => r.url.replace("https://acme.example", "")).join("|")}`;
  }
  const out = (label, got, want) =>
    assert.equal(Number(String(got).split(" ")[0]), Number(String(want).split(" ")[0]), `${label}: ${got}`);
  const only = () => true;
  const T = async (key, label, biz, markupFor, want, opts) =>
    out(`${key} ${label}`, await site(biz, markupFor, opts), want);
  const every = (n) => () => n;
  const UK = {
    businessName: "Acme Plumbing",
    phone: "0113 496 0000",
    address: "12 Park Row, Leeds LS1 5HD",
    footer: "Acme Plumbing, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000."
  };
  const HQ = (name = "Acme Plumbing", ph = "+44 113 496 0000") => node(name, ph, "12 Park Row", "LS1 5HD", "Leeds");
  const YORKTXT = "Our York branch: 3 Micklegate, York YO1 6JX. Call 01904 555 000.";
  const YK = (name = "Acme Plumbing York", loc = "York", pc = "YO1 6JX") =>
    node(name, "+44 1904 555 000", "3 Micklegate", pc, loc);
  const yorkText = (p) => (p === "/york" ? YORKTXT : "");

  await T(
    "B0",
    "control: HQ node on every page but /york, York node on /york",
    UK,
    (p) => (p === "/york" ? one(YK()) : one(HQ())),
    0,
    { textFor: yorkText }
  );
  await T(
    "B1",
    "York node only (no HQ markup anywhere), locality York, page prints York NAP",
    UK,
    (p) => (p === "/york" ? one(YK()) : null),
    0,
    { textFor: yorkText }
  );
  await T(
    "B2",
    "York node only, NO addressLocality (street+postcode only), page prints York NAP",
    UK,
    (p) => (p === "/york" ? one(YK("Acme Plumbing York", "")) : null),
    0,
    { textFor: yorkText }
  );
  await T(
    "B3",
    "York node only, locality 'York', name 'Acme Plumbing North Yorkshire'",
    UK,
    (p) => (p === "/york" ? one(YK("Acme Plumbing North Yorkshire")) : null),
    0,
    { textFor: yorkText }
  );
  await T(
    "B4",
    "York node only, locality 'City of York'",
    UK,
    (p) => (p === "/york" ? one(YK("Acme Plumbing York", "City of York")) : null),
    0,
    { textFor: yorkText }
  );
  await T(
    "B5",
    "York node only, York page shows phone only as tel: link + map (no text address)",
    UK,
    (p) => (p === "/york" ? one(YK()) : null),
    0,
    { textFor: (p) => (p === "/york" ? "Call our York team on 01904 555 000." : "") }
  );
  await T(
    "B6",
    "York node only, York page prints nothing (NAP in an embedded map)",
    UK,
    (p) => (p === "/york" ? one(YK()) : null),
    0
  );
  await T(
    "B7",
    "York node only, locality 'York' but postalCode-less, page prints York NAP",
    UK,
    (p) => (p === "/york" ? one(YK("Acme Plumbing York", "York", "")) : null),
    0,
    { textFor: yorkText }
  );
  await T(
    "B8",
    "HQ only on home (exact brand) + York node on /york, no locality",
    UK,
    (p) => (p === "/" ? one(HQ()) : p === "/york" ? one(YK("Acme Plumbing York", "")) : null),
    0,
    { textFor: yorkText }
  );
  await T(
    "B9",
    "control stale: York node only, but it carries the LEEDS address and old phone (moved/mis-named HQ)",
    UK,
    (p) =>
      p === "/york" ? one(node("Acme Plumbing York", "+44 113 496 1111", "12 Park Row", "LS1 5HD", "Leeds")) : null,
    1
  );

  const FR = { ...UK, businessName: "Acme Plumbing Leeds" };
  const NAT = node("Acme Plumbing", "0800 123 4567", "1 Canary Wharf", "E14 5AB", "London");
  await T(
    "F1",
    "entered 'Acme Plumbing Leeds'; graph franchisee 'Acme Plumbing Leeds' + national 'Acme Plumbing' London, every page",
    FR,
    every(graph(HQ("Acme Plumbing Leeds"), NAT)),
    0
  );
  await T("F2", "entered 'Acme Plumbing'; same graph", UK, every(graph(HQ("Acme Plumbing Leeds"), NAT)), 0);
  await T(
    "F3",
    "entered 'Acme Plumbing Leeds'; national office alone on /about (known L3/L4 class)",
    FR,
    (p) => (p === "/about" ? one(NAT) : one(HQ("Acme Plumbing Leeds"))),
    "1 (older)"
  );
  await T(
    "F4",
    "entered 'Acme Plumbing Leeds'; graph national FIRST then franchisee with STALE phone",
    FR,
    every(graph(NAT, HQ("Acme Plumbing Leeds", "+44 113 496 1111"))),
    6
  );
  await T(
    "F5",
    "entered 'Acme Plumbing Leeds'; franchisee node named 'Acme Plumbing' (brand only) stale phone + national 'Acme Plumbing UK'",
    FR,
    every(
      graph(
        HQ("Acme Plumbing", "+44 113 496 1111"),
        node("Acme Plumbing UK", "0800 123 4567", "1 Canary Wharf", "E14 5AB", "London")
      )
    ),
    6
  );
  await T(
    "F6",
    "entered 'Acme Plumbing Leeds'; franchisee correct + sister franchisee 'Acme Plumbing Leeds North' (Leeds LS17)",
    FR,
    every(
      graph(
        HQ("Acme Plumbing Leeds"),
        node("Acme Plumbing Leeds North", "+44 113 496 2222", "5 Harrogate Rd", "LS17 6AA", "Leeds")
      )
    ),
    0
  );

  const g = (k, label, address, town, street, pc) =>
    T(
      k,
      label,
      { ...UK, address, footer: `Acme Plumbing, ${address}. Call 0113 496 0000.` },
      (p) =>
        p === "/york"
          ? one(node(`Acme Plumbing ${town}`, "+44 1904 555 000", street, pc, town))
          : one(node("Acme Plumbing", "+44 113 496 0000", address.split(",")[0], "LS1 5HD", "Leeds")),
      0,
      { textFor: (p) => (p === "/york" ? `Our ${town} branch: ${street}, ${town} ${pc}. Call 01904 555 000.` : "") }
    );
  await g(
    "G0",
    "control 'Unit 4, Park Row Estate, Leeds LS1 5HD', branch Bradford",
    "Unit 4, Park Row Estate, Leeds LS1 5HD",
    "Bradford",
    "8 Market St",
    "BD1 1AA"
  );
  await g(
    "G1",
    "'Unit 4, Bradford Road Trading Estate, Leeds LS1 5HD', branch 'Acme Plumbing Bradford'",
    "Unit 4, Bradford Road Trading Estate, Leeds LS1 5HD",
    "Bradford",
    "8 Market St",
    "BD1 1AA"
  );
  await g(
    "G2",
    "'Suite 2, Harrogate House, 12 Park Row, Leeds LS1 5HD', branch Harrogate",
    "Suite 2, Harrogate House, 12 Park Row, Leeds LS1 5HD",
    "Harrogate",
    "1 James St",
    "HG1 1AA"
  );
  await g(
    "G3",
    "'1st Floor, York House, Leeds LS1 5HD', branch York",
    "1st Floor, York House, Leeds LS1 5HD",
    "York",
    "3 Micklegate",
    "YO1 6JX"
  );
  await T(
    "G4",
    "US 'Plaza Tower, 500 Houston St, Fort Worth, TX 76102', branch 'Acme Plumbing Houston' on its page",
    {
      businessName: "Acme Plumbing",
      phone: "(817) 555-0100",
      address: "Plaza Tower, 500 Houston St, Fort Worth, TX 76102",
      footer: "Acme Plumbing, Plaza Tower, 500 Houston St, Fort Worth, TX 76102. (817) 555-0100"
    },
    (p) =>
      p === "/york"
        ? one(node("Acme Plumbing Houston", "(713) 555-0199", "900 Main St", "77002", "Houston"))
        : one(node("Acme Plumbing", "(817) 555-0100", "500 Houston St", "76102", "Fort Worth")),
    0,
    { textFor: (p) => (p === "/york" ? "Houston branch: 900 Main St, Houston, TX 77002. (713) 555-0199" : "") }
  );

  await T(
    "Y1",
    "entered 'Leeds Plumbing Co' (Leeds), single site, markup 'Leeds Plumbing Services' stale phone",
    { ...UK, businessName: "Leeds Plumbing Co" },
    every(graph(HQ("Leeds Plumbing Services", "+44 113 496 1111"))),
    6
  );
  await T(
    "Y2",
    "entered 'Leeds Plumbing Co'; HQ + real branch 'Leeds Plumbing Co York' on /york",
    { ...UK, businessName: "Leeds Plumbing Co" },
    (p) => (p === "/york" ? one(YK("Leeds Plumbing Co York")) : one(HQ("Leeds Plumbing Co"))),
    0,
    { textFor: yorkText }
  );
  await T(
    "Y3",
    "brand ends with town word: entered 'Hotel Leeds' (Leeds), home graph 'Hotel Leeds' + nearby partner list shown",
    { ...UK, businessName: "Hotel Leeds" },
    every(graph(HQ("Hotel Leeds"))),
    0
  );
  await T(
    "Y4",
    "entered 'Smile Leeds' (Leeds); single site markup 'Smile Leeds Dental' stale phone",
    { ...UK, businessName: "Smile Leeds" },
    every(graph(HQ("Smile Leeds Dental", "+44 113 496 1111"))),
    6
  );
  await T(
    "Y5",
    "entered 'Acme Plumbing Leeds' (genuine brand, Leeds); one-location; markup 'Acme Plumbing' stale phone",
    FR,
    every(graph(HQ("Acme Plumbing", "+44 113 496 1111"))),
    6
  );
  await T(
    "Y6",
    "entered 'Acme Plumbing Leeds'; HQ 'Acme Plumbing Leeds' + 'Acme Plumbing York' on /york, both correct",
    FR,
    (p) => (p === "/york" ? one(YK()) : one(HQ("Acme Plumbing Leeds"))),
    0,
    { textFor: yorkText }
  );

  const towns10 = ["York", "Hull", "Bath", "Ely", "Ripon", "Selby", "Otley", "Leek", "Wells", "Derby"];
  const br = (t, i) => node(`Acme Plumbing ${t}`, `+44 1904 555 0${10 + i}`, `${i + 1} High St`, `YO${i + 1} 1AA`, t);
  await T(
    "N1",
    "home graph: HQ 'Acme Plumbing Ltd - Head Office' stale phone FIRST + 10 branches 'Acme Plumbing <Town>'",
    UK,
    (p) => (p === "/" ? graph(HQ("Acme Plumbing Ltd - Head Office", "+44 113 496 1111"), ...towns10.map(br)) : null),
    1
  );
  await T(
    "N2",
    "home graph: HQ 'Acme Plumbing and Heating Services Ltd' stale (entered 'Acme Plumbing and Heating Services') + 10 'Acme Plumbing and Heating <Town>'",
    { ...UK, businessName: "Acme Plumbing and Heating Services" },
    (p) =>
      p === "/"
        ? graph(
            HQ("Acme Plumbing and Heating Services Ltd", "+44 113 496 1111"),
            ...towns10.map((t, i) => ({ ...br(t, i), name: `Acme Plumbing and Heating ${t}` }))
          )
        : null,
    1
  );
  await T(
    "N3",
    "control: 6 branches + HQ 'Acme Plumbing Ltd - Head Office' stale",
    UK,
    (p) =>
      p === "/"
        ? graph(HQ("Acme Plumbing Ltd - Head Office", "+44 113 496 1111"), ...towns10.slice(0, 6).map(br))
        : null,
    1
  );

  const K = async (k, label, n, want) => {
    if (!only(k)) return;
    const locs = Array.from({ length: n }, (_, i) => ({
      path: `/loc-${i}`,
      name: `Clinic ${i}`,
      street: `${i + 1} Station Rd`,
      pc: `ZZ${i + 1} 1AA`,
      phone: `+44 20 7946 ${String(1000 + i)}`
    }));
    const paths = ["/", "/contact", ...locs.map((l) => l.path)];
    const allText = locs.map((l) => `${l.name}: ${l.street}, ${l.pc}. ${l.phone}`).join(" ");
    out(
      `${k} ${label}`,
      await site(
        UK,
        (p) => {
          const l = locs.find((x) => x.path === p);
          return l ? one(node(l.name, l.phone, l.street, l.pc, "Leeds", "MedicalClinic")) : one(HQ());
        },
        {
          paths,
          textFor: (p) =>
            p === "/contact"
              ? allText
              : locs.find((x) => x.path === p)
                ? `${locs.find((x) => x.path === p).street}, ${locs.find((x) => x.path === p).pc}`
                : ""
        }
      ),
      want
    );
  };
  await K("K1", "45 unbranded partner/location nodes, all on contact page (control)", 45, 0);
  await K("K2", "60 unbranded location nodes, all on contact page", 60, 0);
  await K("K3", "120 unbranded location nodes, all on contact page", 120, 0);

  const P = (k, label, address, street, pc, want = 0) =>
    T(
      k,
      label,
      { businessName: "Acme Plumbing", phone: "555 010 0000", address, footer: `Acme Plumbing, ${address}.` },
      every(one(node("Acme Plumbing", "555 010 0000", street, pc))),
      want
    );
  await P(
    "P1",
    "US entered ZIP+4 '78702-1234', markup '78702'",
    "1200 Main St, Austin, TX 78702-1234",
    "1200 Main St",
    "78702"
  );
  await P(
    "P2",
    "US entered '78702', markup ZIP+4 '78702-1234'",
    "1200 Main St, Austin, TX 78702",
    "1200 Main St",
    "78702-1234"
  );
  await P(
    "P3",
    "Canada 'Toronto ON M5H 1A1', markup 'M5H1A1'",
    "100 King St W, Toronto ON M5H 1A1",
    "100 King St W",
    "M5H1A1"
  );
  await P(
    "P3s",
    "Canada stale postcode markup 'M5V 2T6' (want 6)",
    "100 King St W, Toronto ON M5H 1A1",
    "100 King St W",
    "M5V 2T6",
    6
  );
  await P("P4", "Eircode 'D02 X285', markup 'D02X285'", "1 Grafton St, Dublin 2, D02 X285", "1 Grafton St", "D02X285");
  await P(
    "P4s",
    "Eircode stale markup 'D04 Y123' (want 6)",
    "1 Grafton St, Dublin 2, D02 X285",
    "1 Grafton St",
    "D04 Y123",
    6
  );
  await P(
    "P5",
    "Eircode typed without space 'D02X285', stale markup 'D04 Y123' (want 6)",
    "1 Grafton St, Dublin 2, D02X285",
    "1 Grafton St",
    "D04 Y123",
    6
  );
  await P(
    "P6",
    "Irish no Eircode 'Main St, Ballymote, Co. Sligo', markup F56 X123",
    "1 Main St, Ballymote, Co. Sligo",
    "1 Main St",
    "F56 X123"
  );
  await P(
    "P7",
    "Japan '〒100-0005 東京都千代田区丸の内1-1-1', markup '100-0005'",
    "〒100-0005 東京都千代田区丸の内1-1-1",
    "丸の内1-1-1",
    "100-0005"
  );
  await P(
    "P7s",
    "Japan 〒100-0005 entered, stale markup '160-0022' (want 6)",
    "〒100-0005 東京都千代田区丸の内1-1-1",
    "丸の内1-1-1",
    "160-0022",
    6
  );
  await P(
    "P8",
    "Japan '〒1000005' (no hyphen) entered, markup '100-0005'",
    "〒1000005 東京都千代田区丸の内1-1-1",
    "丸の内1-1-1",
    "100-0005"
  );
  await P(
    "P9",
    "China '北京市朝阳区建国路88号 100022', stale markup '100020' (want 6)",
    "北京市朝阳区建国路88号 100022",
    "建国路88号",
    "100020",
    6
  );
  await P(
    "P10",
    "Sweden 'Drottninggatan 1, 111 51 Stockholm', stale markup '113 59' (want 6)",
    "Drottninggatan 1, 111 51 Stockholm",
    "Drottninggatan 1",
    "113 59",
    6
  );
  await P(
    "P11",
    "Brazil 'Av. Paulista, 1000, São Paulo - SP' (no CEP), markup 01310-100",
    "Av. Paulista, 1000, São Paulo - SP",
    "Av. Paulista, 1000",
    "01310-100"
  );
  await P(
    "P12",
    "US no ZIP typed but 'Suite 1200', markup 78701",
    "100 Congress Ave, Suite 1200, Austin TX",
    "100 Congress Ave",
    "78701"
  );
  await P(
    "P14",
    "no postcode typed, 'Building 12, 300 51 Main St, Leeds': the house numbers are not read as a '111 51' code",
    "Building 12, 300 51 Main St, Leeds",
    "300 Main St",
    "LS1 5HD"
  );
  await P(
    "P13",
    "Korea '서울특별시 중구 세종대로 110 04524', stale markup '04520' (want 6)",
    "서울특별시 중구 세종대로 110 04524",
    "세종대로 110",
    "04520",
    6
  );

  await T(
    "S1",
    "home 'Acme Plumbing' full address; other pages 'Acme Plumbing Services' no postalCode + stale phone",
    UK,
    (p) =>
      p === "/" ? one(HQ()) : one(node("Acme Plumbing Services", "+44 113 496 1111", "12 Park Row", "", "Leeds")),
    5
  );
  await T(
    "S2",
    "moved, half-updated: home 'Acme Plumbing' NEW address; blog/services 'Acme Plumbing Services' OLD address+phone",
    UK,
    (p) =>
      p === "/" || p === "/contact"
        ? one(HQ())
        : one(node("Acme Plumbing Services", "+44 113 496 1111", "4 Old Road", "LS2 7AA", "Leeds")),
    4
  );
  await T(
    "S3",
    "same but home 'Acme Plumbing' typed postcode 'LS15HD' vs 'LS1 5HD' elsewhere",
    UK,
    (p) =>
      p === "/"
        ? one({ ...HQ(), address: { ...HQ().address, postalCode: "LS15HD" } })
        : one(HQ("Acme Plumbing Services", "+44 113 496 1111")),
    5
  );
  await T(
    "N4",
    "home graph: HQ 'Acme Plumbing Head Office' stale phone FIRST + 10 branches 'Acme Plumbing <Town>'",
    UK,
    (p) => (p === "/" ? graph(HQ("Acme Plumbing Head Office", "+44 113 496 1111"), ...towns10.map(br)) : null),
    1
  );
  await T(
    "N5",
    "home graph: HQ 'Acme Plumbing Leeds' (named for entered town) stale FIRST + 10 branches",
    UK,
    (p) => (p === "/" ? graph(HQ("Acme Plumbing Leeds", "+44 113 496 1111"), ...towns10.map(br)) : null),
    1
  );
  await T(
    "N6",
    "home graph: HQ 'Acme Plumbing Ltd' stale FIRST + 10 branches 'Acme Plumbing <Town>' (names 17-19 chars)",
    UK,
    (p) => (p === "/" ? graph(HQ("Acme Plumbing Ltd", "+44 113 496 1111"), ...towns10.map(br)) : null),
    1
  );
  await T(
    "N7",
    "control: HQ 'Acme Plumbing Head Office' stale FIRST + 9 branches (10 nodes)",
    UK,
    (p) =>
      p === "/" ? graph(HQ("Acme Plumbing Head Office", "+44 113 496 1111"), ...towns10.slice(0, 9).map(br)) : null,
    1
  );
  await T(
    "B10",
    "every page 'Acme Plumbing York' with York NAP in footer, no addressLocality (entered Leeds HQ)",
    UK,
    every(one(YK("Acme Plumbing York", ""))),
    0,
    { footer: `${UK.footer} ${YORKTXT}` }
  );
  await T(
    "B12",
    "York node only, no addressLocality, page prints 'York branch: 3 Micklegate, YO1 6JX' (town before the street)",
    UK,
    (p) => (p === "/york" ? one(YK("Acme Plumbing York", "")) : one(HQ())),
    0,
    { textFor: (p) => (p === "/york" ? "York branch: 3 Micklegate, YO1 6JX, 01904 555 000" : "") }
  );
  await T(
    "B11",
    "every page 'Acme Plumbing York' with locality, York NAP in footer (entered Leeds HQ)",
    UK,
    every(one(YK())),
    0,
    { footer: `${UK.footer} ${YORKTXT}` }
  );
});
