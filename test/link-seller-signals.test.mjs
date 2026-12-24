import assert from "node:assert/strict";
import test from "node:test";
import { sellsPostsSignals } from "../shared/backlink-audit.js";

test("linking pages that openly sell posts are spotted from their links", () => {
  const links = [
    { href: "https://blog.example/write-for-us/", anchorText: "Write for us" },
    { href: "https://blog.example/media-kit", anchorText: "Advertise with us" },
    { href: "https://blog.example/post", anchorText: "Post" }
  ];
  assert.deepEqual(sellsPostsSignals(links, "https://blog.example/post"), ["write-for-us page", "advertise page"]);
  const farm = Array.from({ length: 160 }, (_, index) => ({ href: `https://site${index}.example/`, anchorText: "x" }));
  assert.deepEqual(sellsPostsSignals(farm, "https://farm.example/"), ["160 outbound links to 160 sites"]);
  assert.deepEqual(sellsPostsSignals(links.slice(2), "https://blog.example/post"), []);
});
