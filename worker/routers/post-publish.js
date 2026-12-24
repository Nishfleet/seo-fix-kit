import { lazy, route } from "../lib/route-kit.js";

const load_post_publish = () => import("../routes/post-publish.js");

const ROUTES = [
  ["get", "/api/post-publish", route, lazy(load_post_publish, "postPublishAccounts")],
  ["put", "/api/post-publish/:channel", route, lazy(load_post_publish, "postPublishAccounts")],
  ["delete", "/api/post-publish/:channel", route, lazy(load_post_publish, "postPublishAccounts")],
  ["post", "/api/post-publish/linkedin/connect", route, lazy(load_post_publish, "postPublishAccounts")],
  ["get", "/api/post-publish/linkedin/callback", route, lazy(load_post_publish, "finishLinkedinPublishConnect")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
