import assert from "node:assert/strict";
import test from "node:test";
import { pricingRow } from "../worker/routes/agent-desk.js";

test("our own agent desk quotes real plan prices and the early-bird deal", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const row = await pricingRow(
    { SEOFIXKIT_LAUNCH_DATE: today, DODO_SEOFIXKIT_PRODUCT_FIX_PACK_ID: "prod_fix" },
    "https://seofixkit.com",
    { cache: null }
  );
  assert.match(row.text, /early-bird price until .+, then \$\d+ \(save \d+%\)/);
});
