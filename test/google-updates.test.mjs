import assert from "node:assert/strict";
import test from "node:test";
import { parseGoogleIncidents, updateDuring } from "../shared/google-updates.js";
import { trafficAlertCauseLines } from "../shared/traffic-alerts.js";

test("a rolling Google update is named in drop alerts, and a pre-announcement isn't logged as its start", () => {
  const updates = [
    { name: "November 2026 core update", start: "2026-11-10", end: "2026-11-24" },
    { name: "December 2026 core update", start: "2026-12-16", end: "" }
  ];
  assert.equal(updateDuring(updates, "2026-12-18", "2026-12-20").name, "December 2026 core update");
  assert.equal(updateDuring(updates, "2026-11-28", "2026-11-30").name, "November 2026 core update");
  assert.equal(updateDuring(updates, "2026-12-05", "2026-12-08"), null);
  const lines = trafficAlertCauseLines({ googleUpdate: updates[1], pageChanges: [], drop: 0.4, impressionsDrop: 0.4 });
  assert.match(lines[0], /December 2026 core update has been rolling out since 2026-12-16/);

  const incident = (texts) => [
    {
      id: "abc",
      begin: "2026-11-24T18:00:00Z",
      affected_products: [{ title: "Ranking" }],
      external_desc: "December 2026 core update",
      updates: texts.map(([when, text]) => ({ when, text }))
    }
  ];
  assert.deepEqual(
    parseGoogleIncidents(
      incident([
        [
          "2026-11-24T18:00:00Z",
          "We plan to release the December 2026 core update soon. It will begin rolling out next week."
        ]
      ])
    ),
    []
  );
  const started = parseGoogleIncidents(
    incident([
      ["2026-11-24T18:00:00Z", "We plan to release the December 2026 core update soon."],
      ["2026-12-16T17:00:00Z", "The December 2026 core update is now rolling out."]
    ])
  );
  assert.equal(started[0].start, "2026-12-16");
});
