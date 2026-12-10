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
    bodyBreaks: lines.slice(0, -1).reduce((at, line) => [...at, (at.at(-1) || 0) + line.length + 1], []),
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
  { brand = "Acme Plumbing", type = "Plumber", yorkPhone = "+44 1904 000111" } = {}
) {
  const hq = node(brand, "+44 113 496 0000", "12 Park Row", "LS1 5HD", type);
  const york = node(`${brand} York`, yorkPhone, "1 Stonegate", "YO1 8AA", type);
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
  ["L3it vecchio indirizzo", ["h2:Nuovo indirizzo", "Vecchio indirizzo: Via Vecchia 4, 20122 Milano."], IT]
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
  ["V5b", ["h2:Our phone number has changed", "Please call 0113 496 0000 instead of 0113 496 1111."], {}]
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
  ["W3c", ["Our showroom at 1 Stonegate, York YO1 8AA is now open late. Call 0113 496 0000."], { yorkPhone: CENTRAL }]
];

test("moving notices: stale markup named as old in any notice layout is still flagged", async () => {
  for (const [name, notice] of STALE_HIDDEN) assert.equal(await noticeSite(notice), 6, name);
  for (const [name, notice, business] of STALE_HIDDEN_ELSEWHERE)
    assert.equal(await noticeSite(notice, { business }), 6, name);
  for (const [name, notice, options] of OLD_PHONE_HIDDEN)
    assert.equal(await noticeSite(notice, { schema: OLD_PHONE, ...options }), 6, name);
});

test("moving notices: a real branch's details next to moving or marketing words are left alone", async () => {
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
});
