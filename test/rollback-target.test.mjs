import assert from "node:assert/strict";
import test from "node:test";

import { rollbackTarget } from "../server/rollback-target.mjs";

const deployment = (id, percentage = 100) => ({ versions: [{ version_id: id, percentage }] });

test("the rehearsal rolls back to the newest earlier version and forward to the one serving", () => {
  assert.deepEqual(
    rollbackTarget({ deployments: [deployment("v3"), deployment("v3"), deployment("v2"), deployment("v1")] }),
    {
      serving: "v3",
      previous: "v2"
    }
  );
});

test("a split deployment, where no version takes all traffic, stops the rehearsal", () => {
  assert.throws(
    () =>
      rollbackTarget({
        deployments: [
          {
            versions: [
              { version_id: "a", percentage: 50 },
              { version_id: "b", percentage: 50 }
            ]
          }
        ]
      }),
    /doesn't send all traffic/
  );
});

test("with no earlier version there is nothing to rehearse", () => {
  assert.throws(() => rollbackTarget({ deployments: [deployment("v1"), deployment("v1")] }), /no earlier version/);
});
