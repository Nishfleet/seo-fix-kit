import assert from "node:assert/strict";
import test from "node:test";
import { gscFilterError, gscFilterGroups } from "../worker/routes/search-console-api.js";

test("branded filters and filterLists follow Google's rules and reach the request", () => {
  assert.equal(gscFilterError({ filters: [{ dimension: "brandedClassification", expression: "NON_BRANDED" }] }), "");
  assert.match(
    gscFilterError({ filters: [{ dimension: "brandedClassification", operator: "contains", expression: "BRANDED" }] }),
    /only takes operator equals/
  );
  assert.match(
    gscFilterError({ filters: [{ dimension: "brandedClassification", expression: "brand" }] }),
    /BRANDED or NON_BRANDED/
  );
  assert.match(
    gscFilterError({
      filters: [
        { dimension: "brandedClassification", expression: "BRANDED" },
        { dimension: "query", expression: "shoes" }
      ]
    }),
    /can't combine/
  );
  assert.match(
    gscFilterError({
      filters: [{ dimension: "country", expression: "usa" }],
      filterLists: [{ dimension: "country", expressions: ["deu"] }]
    }),
    /both filters and filterLists/
  );
  assert.deepEqual(
    gscFilterGroups({
      filters: [{ dimension: "brandedClassification", expression: "NON_BRANDED" }],
      filterLists: [
        { dimension: "country", expressions: ["DEU", "aut", "deu"] },
        { dimension: "device", expressions: ["mobile", "TABLET"] }
      ]
    }),
    {
      dimensionFilterGroups: [
        {
          filters: [{ dimension: "brandedClassification", operator: "equals", expression: "NON_BRANDED" }],
          filterLists: [
            { dimension: "country", expressions: ["deu", "aut"] },
            { dimension: "device", expressions: ["MOBILE", "TABLET"] }
          ]
        }
      ]
    }
  );
  assert.deepEqual(gscFilterGroups({}), {});
});
