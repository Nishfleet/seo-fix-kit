import { lazy, route } from "../lib/route-kit.js";

const load_mcp = () => import("../routes/mcp.js");
const load_mcp_oauth = () => import("../routes/mcp-oauth.js");
const load_agent_desk = () => import("../routes/agent-desk.js");

const mcpEndpoint = lazy(load_mcp, "mcpEndpoint");
const mcpServerCard = lazy(load_mcp, "mcpServerCard");
const agentDeskPublic = lazy(load_agent_desk, "agentDeskPublic");
const ownAgentDesk = lazy(load_agent_desk, "ownAgentDesk");
const mcpOAuth = {
  protectedResourceMetadata: lazy(load_mcp_oauth, "protectedResourceMetadata"),
  authorizationServerMetadata: lazy(load_mcp_oauth, "authorizationServerMetadata"),
  openAiAppsChallenge: lazy(load_mcp_oauth, "openAiAppsChallenge"),
  oauthPreflight: lazy(load_mcp_oauth, "oauthPreflight"),
  registerClient: lazy(load_mcp_oauth, "registerClient"),
  exchangeToken: lazy(load_mcp_oauth, "exchangeToken"),
  authorizePage: lazy(load_mcp_oauth, "authorizePage"),
  approveAuthorize: lazy(load_mcp_oauth, "approveAuthorize"),
  resumeAuthorize: lazy(load_mcp_oauth, "resumeAuthorize"),
  pendingAuthorize: lazy(load_mcp_oauth, "pendingAuthorize"),
  switchAuthorizeAccount: lazy(load_mcp_oauth, "switchAuthorizeAccount")
};

export function registerAgentDesk(app) {
  app.all("/agent-desk/*", route(agentDeskPublic));
  for (const path of ["/ask", "/a2a", "/.well-known/agent-card.json", "/.well-known/agent.json"]) {
    app.on(["GET", "POST", "OPTIONS"], path, route(ownAgentDesk));
  }
}

export function register(app) {
  app.all("/mcp", route(mcpEndpoint));
  app.get("/.well-known/mcp/server-card.json", route(mcpServerCard));
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
    app.get(path, route(mcpOAuth.protectedResourceMetadata));
  }
  app.get("/.well-known/oauth-authorization-server", route(mcpOAuth.authorizationServerMetadata));
  app.get("/.well-known/openai-apps-challenge", route(mcpOAuth.openAiAppsChallenge));
  for (const path of [
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-authorization-server",
    "/oauth/register",
    "/oauth/token"
  ]) {
    app.options(path, mcpOAuth.oauthPreflight);
  }
  app.post("/oauth/register", route(mcpOAuth.registerClient));
  app.post("/oauth/token", route(mcpOAuth.exchangeToken));
  app.get("/oauth/authorize", route(mcpOAuth.authorizePage));
  app.post("/oauth/authorize", route(mcpOAuth.approveAuthorize));
  app.get("/oauth/authorize/resume", route(mcpOAuth.resumeAuthorize));
  app.get("/oauth/authorize/pending", route(mcpOAuth.pendingAuthorize));
  app.post("/oauth/authorize/switch-account", route(mcpOAuth.switchAuthorizeAccount));
}
