import assert from "node:assert/strict";
import test from "node:test";
import { HELP_ARTICLES } from "../shared/help-articles.js";

test("paid research and post stacks have help articles", () => {
  const slugs = new Set(HELP_ARTICLES.map((article) => article.slug));
  assert.ok(slugs.has("keyword-research"));
  assert.ok(slugs.has("post-stack"));
});
