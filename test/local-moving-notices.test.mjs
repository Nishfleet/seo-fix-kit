import assert from "node:assert/strict";
import test from "node:test";
import { schemaNodes } from "../shared/aeo-signals.js";
import { localBusinessSchema } from "../shared/local-depth.js";
import { buildLocalSeoAudit } from "../shared/local-seo-audit.js";

const BUSINESS = { businessName: "Acme Plumbing", phone: "0113 496 0000", address: "12 Park Row, Leeds LS1 5HD" };
const CENTRAL = "0113 496 0000";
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

async function noticeSite(notice, { schema, phoneHrefs = [] } = {}) {
  const markup = schema || graph(node("Acme Plumbing Leeds", "+44 113 496 0000", "4 Old Road", "LS2 7AA"));
  const footer = "Acme Plumbing, 12 Park Row, Leeds LS1 5HD. Call 0113 496 0000.";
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
    BUSINESS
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
  ["W3c", ["Our showroom at 1 Stonegate, York YO1 8AA is now open late. Call 0113 496 0000."], { yorkPhone: CENTRAL }]
];

test("moving notices: stale markup named as old in any notice layout is still flagged", async () => {
  for (const [name, notice] of STALE_HIDDEN) assert.equal(await noticeSite(notice), 6, name);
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
});
