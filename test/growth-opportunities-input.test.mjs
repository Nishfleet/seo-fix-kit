import assert from "node:assert/strict";
import test from "node:test";
import { buildGrowthOpportunities } from "../shared/growth-opportunities.js";

test("growth opportunities treat a null report section like a missing one", () => {
  const sections = {
    searchPerformance: null,
    search_performance: null,
    repairPlan: null,
    keywordRankAudit: null,
    keyword_rank_audit: null,
    competitorBenchmark: null,
    competitor_benchmark: null,
    aiAnswerReadiness: null,
    ai_answer_readiness: null,
    crawlIntelligence: null,
    crawl_intelligence: null
  };
  assert.deepEqual(buildGrowthOpportunities(/** @type {never} */ (sections)), buildGrowthOpportunities({}));
});
