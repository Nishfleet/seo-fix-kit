import { lazy, route } from "../lib/route-kit.js";

const load_ai_visibility = () => import("../routes/ai-visibility.js");

const ROUTES = [
  ["get", "/api/ai-visibility", route, lazy(load_ai_visibility, "getAiVisibility")],
  ["post", "/api/ai-visibility/sites", route, lazy(load_ai_visibility, "createAiVisibilitySite")],
  ["get", "/api/ai-visibility/sites/:id", route, lazy(load_ai_visibility, "getAiVisibilitySite")],
  ["get", "/api/ai-visibility/sites/:id/ideas", route, lazy(load_ai_visibility, "getAiVisibilityIdeas")],
  ["get", "/api/ai-visibility/sites/:id/follow-ups", route, lazy(load_ai_visibility, "getAiFollowUps")],
  ["post", "/api/ai-visibility/sites/:id/follow-ups/track", route, lazy(load_ai_visibility, "trackAiFollowUp")],
  ["get", "/api/ai-visibility/sites/:id/topics", route, lazy(load_ai_visibility, "getAiVisibilityTopics")],
  ["get", "/api/ai-visibility/sites/:id/consensus", route, lazy(load_ai_visibility, "getAiVisibilityConsensus")],
  ["get", "/api/ai-visibility/sites/:id/sentiment", route, lazy(load_ai_visibility, "getAiVisibilitySentiment")],
  ["get", "/api/ai-visibility/sites/:id/answers.csv", route, lazy(load_ai_visibility, "getAiVisibilityAnswersCsv")],
  ["get", "/api/ai-visibility/sites/:id/cited-sources", route, lazy(load_ai_visibility, "getAiVisibilityCitedSources")],
  ["post", "/api/ai-visibility/sites/:id/prompt-volumes", route, lazy(load_ai_visibility, "getAiPromptVolumes")],
  ["post", "/api/ai-visibility/mentions", route, lazy(load_ai_visibility, "lookupAiMentions")],
  ["patch", "/api/ai-visibility/sites/:id", route, lazy(load_ai_visibility, "updateAiVisibilitySite")],
  ["post", "/api/ai-visibility/sites/:id/run", route, lazy(load_ai_visibility, "runAiVisibilitySiteNow")],
  ["delete", "/api/ai-visibility/sites/:id", route, lazy(load_ai_visibility, "deleteAiVisibilitySite")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
