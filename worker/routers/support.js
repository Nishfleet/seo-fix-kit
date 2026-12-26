import { lazy, paramRoute, route } from "../lib/route-kit.js";
import * as support from "../routes/support.js";

const load_client_errors = () => import("../routes/client-errors.js");
const load_feedback = () => import("../routes/feedback.js");
const load_roadmap = () => import("../routes/roadmap.js");

const ROUTES = [
  ["get", "/api/support/answers", route, support.getSupportAnswers],
  ["post", "/api/support/messages", route, support.postSupportMessage],
  ["post", "/api/support/answers/shown", route, support.postAnswersShown],
  ["post", "/api/client-errors", route, lazy(load_client_errors, "recordClientError")],
  ["get", "/support/csat/:token", route, support.showSupportCsat],
  ["post", "/support/csat/:token", route, support.saveSupportCsat],
  ["get", "/feedback/:token", route, lazy(load_feedback, "showFeedback")],
  ["post", "/feedback/:token", route, lazy(load_feedback, "saveFeedback")],
  ["get", "/cancel-feedback/:eventId", route, lazy(load_feedback, "showCancelFeedback")],
  ["post", "/cancel-feedback/:eventId", route, lazy(load_feedback, "saveCancelFeedback")],
  ["post", "/roadmap/:id/vote", paramRoute, lazy(load_roadmap, "voteRoadmap")]
];

const showRoadmap = lazy(load_roadmap, "showRoadmap");

function roadmapPage(c) {
  const look = { newLook: c.get("look") === "new" };
  if (look.newLook) c.set("lookFinal", true);
  return showRoadmap(c.req.raw, c.env, look);
}

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
  app.get("/roadmap", roadmapPage);
}
