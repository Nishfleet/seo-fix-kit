import assert from "node:assert/strict";
import test from "node:test";
import {
  BETA_MONITOR_LIMIT,
  OFFER_CATALOG,
  PAID_MONITOR_LIMIT,
  monitoringAccessFromEntitlements,
  offerCatalog
} from "./offers.js";

const monitoringOffer = OFFER_CATALOG.find((offer) => offer.key === "proof_monitoring");

test("a paid monitoring plan never covers fewer sites than the free beta allowance", () => {
  assert.ok(
    PAID_MONITOR_LIMIT >= BETA_MONITOR_LIMIT,
    `paid monitoring covers ${PAID_MONITOR_LIMIT} sites, the free beta allowance covers ${BETA_MONITOR_LIMIT}`
  );
  assert.equal(monitoringOffer.limits.monitoredSites, PAID_MONITOR_LIMIT);
});

test("every offer carries the copy a buyer reads before paying", () => {
  for (const offer of OFFER_CATALOG) {
    assert.ok(offer.name && offer.description && offer.availability, `${offer.key} needs buyer-facing copy`);
    assert.ok(offer.requirements.length > 0, `${offer.key} needs its requirements listed`);
  }
});

test("a stored limit that is not a number never replaces the plan's numeric limit", () => {
  const [fixPack] = offerCatalog({
    entitlements: [{ offer_key: "fix_pack", status: "active", limits_json: '{"reports":"unlimited","reruns":3}' }]
  });
  assert.deepEqual(fixPack.limits, { reports: 1, reruns: 3 });
});

test("with paid-only monitoring, nobody without Pro or Agency gets free monitors, and paying never lowers the limit", () => {
  const free = monitoringAccessFromEntitlements([], 2, { paidOnly: true });
  assert.equal(free.status, "plan_required");
  assert.equal(free.limit, 0);
  assert.equal(free.remaining, 0);
  const pro = monitoringAccessFromEntitlements([{ offer_key: "proof_monitoring", status: "active" }], 2, {
    paidOnly: true
  });
  assert.equal(pro.status, "active");
  assert.ok(pro.limit >= 5);
  const agency = monitoringAccessFromEntitlements([{ offer_key: "agency_workspace", status: "active" }], 2, {
    paidOnly: true
  });
  assert.equal(agency.status, "active");
  assert.equal(agency.limit, 25);
  const cancelled = monitoringAccessFromEntitlements([{ offer_key: "agency_workspace", status: "cancelled" }], 0, {
    paidOnly: true
  });
  assert.equal(cancelled.limit, 0);
});
