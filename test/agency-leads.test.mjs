import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import test from "node:test";
import {
  areaFromPlace,
  cleanCity,
  cleanWebsite,
  leadCategory,
  leadRows,
  leadsFromOverpass,
  overpassQuery
} from "../shared/agency-leads.js";
import { findLeads } from "../worker/routes/agency-leads.js";
import { createTestD1 } from "./support/d1.mjs";

const OWNER = "agency@example.com";
const now = () => new Date().toISOString();

const OVERPASS = {
  elements: [
    {
      type: "node",
      id: 1,
      tags: { name: "Bright Smiles", amenity: "dentist", website: "brightsmiles.example", phone: "0113 000" }
    },
    { type: "way", id: 2, tags: { name: "Bright Smiles Leeds", website: "https://www.brightsmiles.example/leeds" } },
    {
      type: "node",
      id: 3,
      tags: { name: "Corner Dental", "addr:housenumber": "4", "addr:street": "High St", "addr:city": "Leeds" }
    },
    { type: "node", id: 4, tags: { amenity: "dentist" } },
    { type: "node", id: 5, tags: { name: "Bad Link", website: "javascript:alert(1)" } }
  ]
};

test("place lookups become Overpass areas, and the query only asks for named businesses", () => {
  assert.deepEqual(areaFromPlace({ osm_type: "relation", osm_id: 87_515, display_name: "Leeds" }), {
    areaId: 3_600_087_515,
    name: "Leeds"
  });
  assert.equal(areaFromPlace({ osm_type: "node", osm_id: 9, lat: "53.8", lon: "-1.55" }).radius, 15_000);
  assert.equal(areaFromPlace(null), null);
  const query = overpassQuery(leadCategory("bar"), { areaId: 3_600_087_515 });
  assert.match(query, /area\(id:3600087515\)->\.a;/);
  assert.match(query, /nwr\["amenity"="bar"\]\["name"\]\(area\.a\);nwr\["amenity"="pub"\]/);
  assert.match(overpassQuery(leadCategory("bar"), { lat: 1, lon: 2, radius: 5000 }), /around:5000,1\.00000,2\.00000/);
  assert.equal(cleanCity('Leeds"];out;[x'), "Leeds ;out; x");
  assert.equal(cleanWebsite("javascript:alert(1)"), "");
  assert.equal(cleanWebsite("www.acme.co.uk; https://other.example"), "https://www.acme.co.uk/");
});

test("leads keep one row per website, list sites first and export cleanly", () => {
  const leads = leadsFromOverpass(OVERPASS);
  assert.deepEqual(
    leads.map((lead) => [lead.name, lead.website]),
    [
      ["Bright Smiles", "https://brightsmiles.example/"],
      ["Bad Link", ""],
      ["Corner Dental", ""]
    ]
  );
  assert.equal(leads[2].address, "4 High St, Leeds");
  assert.equal(leads[0].osmUrl, "https://www.openstreetmap.org/node/1");
  assert.equal(leadRows(leads).length, 4);
});

function world({ agency = true } = {}) {
  const db = createTestD1();
  const token = randomBytes(32).toString("hex");
  db.insert("beta_sessions", {
    token_hash: createHash("sha256").update(token).digest("hex"),
    owner_email: OWNER,
    created_at: now(),
    expires_at: "2099-01-01T00:00:00.000Z",
    last_seen_at: now(),
    access_mode: "self-serve"
  });
  if (agency)
    db.insert("offer_entitlements", {
      id: "ent-1",
      owner_email: OWNER,
      offer_key: "agency_workspace",
      status: "active",
      created_at: now(),
      updated_at: now()
    });
  const calls = [];
  const fetcher = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("nominatim"))
      return Response.json([{ osm_type: "relation", osm_id: 87_515, display_name: "Leeds, England" }]);
    return Response.json(OVERPASS);
  };
  const run = (payload) =>
    findLeads(
      new Request("https://seofixkit.com/api/agency/leads", {
        method: "POST",
        headers: { cookie: `sfk_beta_session=${token}`, "content-type": "application/json" },
        body: JSON.stringify(payload)
      }),
      { WAITLIST_DB: db },
      {},
      "https://seofixkit.com",
      null,
      { fetcher }
    );
  return { db, run, calls };
}

test("the lead finder searches OpenStreetMap once per city and caches the answer", async () => {
  const { run, calls } = world();
  const first = await run({ category: "dentist", city: "Leeds" });
  assert.equal(first.status, 200);
  const body = await first.json();
  assert.equal(body.cached, false);
  assert.equal(body.area, "Leeds, England");
  assert.equal(body.leads.length, 3);
  assert.match(body.attribution, /OpenStreetMap contributors/);
  assert.equal(calls.length, 2);
  assert.match(calls[0].init.headers["user-agent"], /SEOFixKit/);
  assert.match(decodeURIComponent(calls[1].init.body), /amenity"="dentist/);
  assert.ok(calls.every((call) => !/google/i.test(call.url)));

  const again = await (await run({ category: "dentist", city: "leeds" })).json();
  assert.equal(again.cached, true);
  assert.equal(calls.length, 2);
  assert.equal((await run({ category: "nope", city: "Leeds" })).status, 400);
  assert.equal((await run({ category: "dentist", city: "" })).status, 400);
});

test("the lead finder needs Agency Workspace", async () => {
  const { run, calls } = world({ agency: false });
  assert.equal((await run({ category: "dentist", city: "Leeds" })).status, 402);
  assert.equal(calls.length, 0);
});
