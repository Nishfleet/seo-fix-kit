import assert from "node:assert/strict";
import test from "node:test";
import { authorityTarget, authorityTargetFindings } from "../shared/authority-target.js";
import { prospectKind } from "../shared/link-opportunities.js";

test("authority target is the median of top 3 organic and map rivals, and local prospects come first", () => {
  const rankTracking = {
    status: "ready",
    domain: "plumb.example",
    ownAuthority: 20,
    keywords: [
      {
        keyword: "plumber leeds",
        top: [
          { domain: "a.example", authority: 30 },
          { domain: "plumb.example", authority: 20 },
          { domain: "b.example", authority: 40 },
          { domain: "c.example", authority: 50 }
        ]
      }
    ]
  };
  const grid = { status: "ready", rivals: [{ name: "Rival", authority: 36 }] };
  const target = authorityTarget({ rankTracking, grid });
  assert.equal(target.organicMedian, 40);
  assert.equal(target.mapMedian, 36);
  assert.equal(target.target, 38);
  assert.equal(target.gap, 18);
  assert.match(authorityTargetFindings(target)[0].title, /18 points below/);
  assert.equal(prospectKind("leedsrugbyclub.co.uk", ["Leeds"]), "local sponsorship");
  assert.equal(prospectKind("leedsnews.com", ["Leeds"]), "local press");
  assert.equal(prospectKind("plumbingforum.com", ["Leeds"], true), "niche");
  assert.equal(prospectKind("bigsite.com", ["Leeds"]), "");
});
