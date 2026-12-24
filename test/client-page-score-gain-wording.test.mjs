import assert from "node:assert/strict";
import test from "node:test";
import { clientText } from "../shared/client-locale.js";

test("a client page says +1 point for a one-point gain and +5 points for more", () => {
  assert.equal(clientText("en", "points", { points: 1 }), "+1 point");
  assert.equal(clientText("en", "points", { points: 5 }), "+5 points");
  assert.equal(clientText("de", "points", { points: 1 }), "+1 Punkt");
  assert.equal(clientText("es", "points", { points: 3 }), "+3 puntos");
  assert.equal(clientText("ja", "points", { points: 1 }), "+1 ポイント");
});
