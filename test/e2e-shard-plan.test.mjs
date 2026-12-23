import assert from "node:assert/strict";
import test from "node:test";
import { planShards, recordTimes, reportTests } from "../e2e/shard-plan.mjs";

const ids = Array.from({ length: 200 }, (_, index) => `[desktop] › f${index % 7}.spec.mjs › test ${index}`);
const times = Object.fromEntries(ids.map((id, index) => [id, ((index * 7919) % 23_000) + 300]));

test("every test lands on exactly one shard, and every shard computes the same plan", () => {
  const plan = planShards(ids, times, 4);
  const all = plan.flatMap((shard) => shard.ids);
  assert.equal(all.length, ids.length);
  assert.deepEqual([...all].sort(), [...ids].sort());
  assert.deepEqual(planShards([...ids].reverse(), times, 4), plan, "the order tests are listed in doesn't matter");
});

test("shards end within one test's time of each other, where equal test counts were minutes apart", () => {
  const plan = planShards(ids, times, 4);
  const longest = Math.max(...Object.values(times));
  const loads = plan.map((shard) => shard.ms);
  assert.ok(Math.max(...loads) - Math.min(...loads) <= longest, loads.join(", "));
  const byCount = [0, 1, 2, 3].map((shard) =>
    ids.filter((_, index) => index % 4 === shard).reduce((sum, id) => sum + times[id], 0)
  );
  assert.ok(Math.max(...loads) <= Math.max(...byCount));
});

test("a test with no recorded time counts as the median, and recording drops tests that are gone", () => {
  const plan = planShards([...ids, "[mobile] › new.spec.mjs › brand new"], times, 4);
  assert.equal(plan.flatMap((shard) => shard.ids).length, ids.length + 1);
  const recorded = recordTimes({ "[desktop] › gone.spec.mjs › old": 5000, [ids[0]]: 900 }, [
    { id: ids[0], ms: 1234 },
    { id: ids[1], ms: null }
  ]);
  assert.deepEqual(recorded, { [ids[0]]: 1200 });
});

test("tests are named the way --test-list reads them, and a title with its separator is refused", () => {
  const report = {
    suites: [
      {
        title: "report.spec.mjs",
        specs: [
          {
            file: "report.spec.mjs",
            title: "opens",
            tests: [
              {
                projectName: "desktop",
                results: [
                  { status: "failed", duration: 9 },
                  { status: "passed", duration: 4200 }
                ]
              }
            ]
          }
        ],
        suites: [
          {
            title: "new look",
            specs: [{ file: "report.spec.mjs", title: "closes", tests: [{ projectName: "mobile", results: [] }] }]
          }
        ]
      }
    ]
  };
  assert.deepEqual(reportTests(report), [
    { id: "[desktop] › report.spec.mjs › opens", ms: 4200 },
    { id: "[mobile] › report.spec.mjs › new look › closes", ms: null }
  ]);
  report.suites[0].specs[0].title = "Developers › Docs";
  assert.throws(() => reportTests(report), /can't contain "›"/);
});
