import assert from "node:assert/strict";
import { test } from "node:test";
import { EARLY_BIRD, earlyBirdOffer } from "../../shared/early-bird.js";
import { fixPackScheduledPrice } from "../../worker/lib/plan-pricing.js";

const DAY = 86_400_000;

function launchDates() {
  const dates = [];
  for (let time = Date.UTC(2026, 0, 1); time <= Date.UTC(2030, 11, 31); time += DAY) {
    dates.push(new Date(time).toISOString().slice(0, 10));
  }
  return dates;
}

test("early bird proof: badge and charged price agree at every boundary of every launch date 2026-2030", () => {
  for (const date of launchDates()) {
    const launch = Date.parse(`${date}T00:00:00Z`);
    const ends = launch + EARLY_BIRD.days * DAY;
    const probes = [launch - 1, launch, launch + 1, (launch + ends) / 2, ends - 1, ends, ends + 1, ends + 365 * DAY];
    for (const time of probes) {
      const now = new Date(time);
      const offer = earlyBirdOffer(date, now);
      const charged = fixPackScheduledPrice(date, now).amountMinor / 100;
      assert.equal(offer !== null, time >= launch && time < ends, `${date} at ${now.toISOString()}`);
      assert.equal(
        charged,
        time >= ends ? EARLY_BIRD.regularPrice : EARLY_BIRD.price,
        `${date} at ${now.toISOString()}`
      );
      if (offer) {
        assert.equal(charged, EARLY_BIRD.price);
        assert.equal(offer.savePercent, 67);
        assert.equal(offer.endsAt, new Date(ends).toISOString());
        assert.match(offer.endsLabel, new RegExp(String(new Date(ends - DAY).getUTCDate())));
      }
    }
  }
});

test("early bird proof: no launch date means no badge and the early price", () => {
  for (const value of [undefined, "", "2026-13-40", "soon", "2026-1-1"]) {
    assert.equal(earlyBirdOffer(value, new Date()), null);
    assert.equal(fixPackScheduledPrice(value, new Date()).amountMinor, EARLY_BIRD.price * 100);
  }
});
