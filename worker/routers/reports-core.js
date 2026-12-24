import { badgeRoute, lazy, paramRoute, route } from "../lib/route-kit.js";
import { pingIndexingApi } from "../lib/verticals.js";

const load_agency = () => import("../routes/agency.js");
const load_badges = () => import("../routes/badges.js");
const load_bulk = () => import("../routes/bulk.js");
const load_channels = () => import("../routes/channels.js");
const load_clarity = () => import("../routes/clarity.js");
const load_comments = () => import("../routes/comments.js");
const load_fix_kit = () => import("../routes/fix-kit.js");
const load_github = () => import("../routes/github.js");
const load_gitlab = () => import("../routes/gitlab.js");
const load_integrations = () => import("../routes/integrations.js");
const load_link_opportunities = () => import("../routes/link-opportunities.js");
const load_outreach_mail = () => import("../routes/outreach-mail.js");
const load_proof = () => import("../routes/proof.js");
const load_reports = () => import("../routes/reports.js");
const load_shares = () => import("../routes/shares.js");
const load_agent_desk = () => import("../routes/agent-desk.js");
const load_autopilot = () => import("../routes/autopilot.js");
const load_fan_out = () => import("../routes/fan-out.js");
const load_repair_agent = () => import("../routes/repair-agent.js");
const load_report_translation = () => import("../routes/report-translation.js");

const runReportTranslation = lazy(load_report_translation, "runReportTranslation");
const runReportFanOut = lazy(load_fan_out, "runReportFanOut");
const agentDeskOwner = lazy(load_agent_desk, "agentDeskOwner");

const ROUTES = [
  ["delete", "/api/report-shares/:id", route, lazy(load_shares, "revokeReportShare")],
  ["get", "/api/reports/:id/shares", route, lazy(load_shares, "listReportShares")],
  ["post", "/api/reports/:id/share", route, lazy(load_shares, "createReportShare")],
  ["get", "/api/reports/:id/client.pdf", route, lazy(load_shares, "getPrivateReportPdf")],
  ["get", "/api/reports/:id/comments", route, lazy(load_comments, "listComments")],
  ["post", "/api/reports/:id/comments", route, lazy(load_comments, "addComment")],
  ["delete", "/api/reports/:id/comments/:commentId", route, lazy(load_comments, "deleteComment")],
  ["get", "/api/reports/:id/collaboration", route, lazy(load_reports, "getReportCollaboration")],
  ["get", "/api/reports/:id/compare", route, lazy(load_reports, "compareReports")],
  ["patch", "/api/reports/:id/collaboration", route, lazy(load_reports, "saveReportCollaboration")],
  ["post", "/api/reports/:id/bulk", route, lazy(load_bulk, "bulkUpdate")],
  ["post", "/api/reports/:id/ignored-issues", route, lazy(load_reports, "changeIgnoredIssue")],
  ["delete", "/api/reports/:id/ignored-issues", route, lazy(load_reports, "changeIgnoredIssue")],
  ["post", "/api/reports/:id/indexing-ping", route, pingIndexingApi],
  ["put", "/api/reports/:id/outreach", route, lazy(load_link_opportunities, "saveReportOutreach")],
  ["post", "/api/reports/:id/outreach/send", route, lazy(load_outreach_mail, "sendReportOutreach")],
  ["get", "/api/reports/:id/outreach/messages", route, lazy(load_outreach_mail, "getReportOutreachMessages")],
  ["get", "/api/reports/:id/brief.md", route, lazy(load_reports, "getSavedReport")],
  ["get", "/api/reports/:id/remediation-brief.json", route, lazy(load_reports, "getSavedReport")],
  ["get", "/api/reports/:id/issues.xlsx", route, lazy(load_reports, "getSavedReport")],
  ["get", "/api/reports/:id", route, lazy(load_reports, "getSavedReport")],
  ["get", "/api/reports/:id/badge", badgeRoute, lazy(load_badges, "getScoreBadgeForReport")],
  ["get", "/api/reports/:id/fix-kit", badgeRoute, lazy(load_fix_kit, "getFixKit")],
  ["get", "/api/reports/:id/fix-kit.zip", badgeRoute, lazy(load_fix_kit, "downloadFixKit")],
  ["get", "/api/reports/:id/github-pr", badgeRoute, lazy(load_github, "listFixPullRequests")],
  ["post", "/api/reports/:id/github-pr", badgeRoute, lazy(load_github, "createFixPullRequest")],
  ["post", "/api/reports/:id/badge", badgeRoute, lazy(load_badges, "createScoreBadge")],
  ["get", "/api/reports/:id/proof", paramRoute, lazy(load_proof, "getProof")],
  ["put", "/api/reports/:id/goals", paramRoute, lazy(load_proof, "saveGoal")],
  ["get", "/api/reports/:id/tracker-pushes", paramRoute, lazy(load_integrations, "listTrackerPushes")],
  ["post", "/api/reports/:id/tracker-push", paramRoute, lazy(load_integrations, "pushToTracker")],
  ["post", "/api/reports/:id/feed", paramRoute, lazy(load_integrations, "createReportFeed")],
  ["delete", "/api/reports/:id/feed", paramRoute, lazy(load_integrations, "revokeReportFeed")],
  ["get", "/api/reports/:id/clarity", paramRoute, lazy(load_clarity, "getReportClarity")],
  ["post", "/api/reports/:id/clarity", paramRoute, lazy(load_clarity, "connectReportClarity")],
  ["post", "/api/reports/:id/clarity/sync", paramRoute, lazy(load_clarity, "syncReportClarity")],
  ["delete", "/api/reports/:id/clarity", paramRoute, lazy(load_clarity, "deleteReportClarity")],
  ["get", "/api/reports/:id/gitlab-mr", paramRoute, lazy(load_gitlab, "listGitLabMergeRequests")],
  ["post", "/api/reports/:id/gitlab-mr", paramRoute, lazy(load_gitlab, "createGitLabMergeRequest")],
  ["get", "/api/reports/:id/channels/pinterest", paramRoute, lazy(load_channels, "getPinterestPages")],
  ["get", "/api/reports/:id/channels/youtube", paramRoute, lazy(load_channels, "getYouTubeChannel")],
  ["post", "/api/reports/:id/proposals", badgeRoute, lazy(load_agency, "createProposal")],
  ["get", "/api/reports/:id/client-summary", badgeRoute, lazy(load_agency, "getClientSummary")],
  ["post", "/api/reports/:id/client-summary", badgeRoute, lazy(load_agency, "runClientSummary")],
  ["put", "/api/reports/:id/client-summary", badgeRoute, lazy(load_agency, "updateClientSummary")],
  ["post", "/api/reports/:id/send-to-clients", badgeRoute, lazy(load_agency, "sendReportToClientsNow")],
  ["get", "/api/reports/:id/agent-desk", route, agentDeskOwner],
  ["post", "/api/reports/:id/agent-desk", route, agentDeskOwner],
  ["delete", "/api/reports/:id/agent-desk", route, agentDeskOwner],
  ["post", "/api/reports/:id/translations/:language", route, (request, env) => runReportTranslation(request, env)],
  ["post", "/api/reports/:id/fan-out", route, (request, env) => runReportFanOut(request, env)],
  [
    "get",
    "/api/reports/:id/repair-actions/:actionId/implementation.md",
    route,
    lazy(load_repair_agent, "getRepairActionImplementationPack")
  ],
  ["get", "/api/reports/:id/autopilot", paramRoute, lazy(load_autopilot, "autopilotSettings")],
  ["put", "/api/reports/:id/autopilot", paramRoute, lazy(load_autopilot, "autopilotSettings")],
  ["post", "/api/reports/:id/autopilot/runs/:runId/approve", paramRoute, lazy(load_autopilot, "approveAutopilotRun")],
  ["post", "/api/reports/:id/autopilot/runs/:runId/dismiss", paramRoute, lazy(load_autopilot, "dismissAutopilotRun")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
