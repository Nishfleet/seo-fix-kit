import { lazy, route } from "../lib/route-kit.js";

const load_crawler_hits = () => import("../routes/crawler-hits.js");
const load_real_visitors = () => import("../routes/real-visitors.js");

export function register(app) {
  app.post("/api/crawler-hits", route(lazy(load_crawler_hits, "ingestCrawlerHits")));
  app.post("/api/rum", route(lazy(load_real_visitors, "ingestRealVisitor")));
  app.options("/api/rum", lazy(load_real_visitors, "rumPreflight"));
  app.get("/rum.js", lazy(load_real_visitors, "rumScript"));
}
