import assert from "node:assert/strict";
import test from "node:test";
import { hubspotRedirectFor } from "../shared/fix-apply/hubspot.js";

const connection = { id: "h1", meta: {}, credentials: { accessToken: "t" } };

/** @param {{ id: string, routePrefix: string }[]} results */
const listing = (results) => async () => Response.json({ results, paging: {} });

test("HubSpot: a redirect written with this site's domain is found, so it is updated instead of duplicated", async () => {
  for (const routePrefix of ["https://www.acme.com/old-page", "acme.com/old-page/"]) {
    const found = await hubspotRedirectFor(
      listing([{ id: "7", routePrefix }]),
      connection,
      "https://www.acme.com/old-page"
    );
    assert.equal(found?.id, "7", routePrefix);
  }
});

test("HubSpot: a redirect for another domain on the same path is never taken as this page's", async () => {
  for (const routePrefix of ["https://shop.other.com/old-page", "shop.other.com/old-page"]) {
    const found = await hubspotRedirectFor(
      listing([{ id: "8", routePrefix }]),
      connection,
      "https://www.acme.com/old-page"
    );
    assert.equal(found, null, routePrefix);
  }
});

test("HubSpot: a path-only redirect still matches on any of the account's domains", async () => {
  const found = await hubspotRedirectFor(
    listing([{ id: "9", routePrefix: "/Old-Page/" }]),
    connection,
    "https://www.acme.com/old-page"
  );
  assert.equal(found?.id, "9");
});
