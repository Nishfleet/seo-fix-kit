import { badgeRoute, lazy, route } from "../lib/route-kit.js";

const load_agency = () => import("../routes/agency.js");
const load_agency_leads = () => import("../routes/agency-leads.js");
const load_agency_onboarding = () => import("../routes/agency-onboarding.js");
const load_content_briefs = () => import("../routes/content-briefs.js");
const load_reports = () => import("../routes/reports.js");
const load_saved_views = () => import("../routes/saved-views.js");
const load_shares = () => import("../routes/shares.js");

const ROUTES = [
  ["get", "/api/team", route, lazy(load_reports, "getTeamMembers")],
  ["post", "/api/team/members", route, lazy(load_reports, "createTeamMember")],
  ["patch", "/api/team/members/:id", route, lazy(load_reports, "updateTeamMember")],
  ["delete", "/api/team/members/:id", route, lazy(load_reports, "revokeTeamMember")],
  ["get", "/api/team/my-fixes", route, lazy(load_reports, "listMyFixes")],
  ["get", "/api/team/workspaces", route, lazy(load_reports, "listWorkspaces")],
  ["post", "/api/team/workspace", route, lazy(load_reports, "switchWorkspace")],
  ["post", "/api/team/invites", route, lazy(load_reports, "answerTeamInvite")],
  ["get", "/api/report-domains", route, lazy(load_shares, "listReportDomains")],
  ["post", "/api/report-domains", route, lazy(load_shares, "createReportDomain")],
  ["post", "/api/report-domains/:id/verify", route, lazy(load_shares, "verifyReportDomain")],
  ["delete", "/api/report-domains/:id", route, lazy(load_shares, "revokeReportDomain")],
  ["get", "/api/saved-views", route, lazy(load_saved_views, "listSavedViews")],
  ["post", "/api/saved-views", route, lazy(load_saved_views, "createSavedView")],
  ["delete", "/api/saved-views/:id", route, lazy(load_saved_views, "deleteSavedView")],
  ["get", "/api/brief-shares/:token", route, lazy(load_content_briefs, "getSharedBrief")],
  ["put", "/api/brief-shares/:token/draft", route, lazy(load_content_briefs, "saveSharedBriefDraft")],
  ["get", "/api/brief-shares/:token/drafts", route, lazy(load_content_briefs, "getSharedBriefDrafts")],
  ["post", "/api/brief-shares/:token/score", route, lazy(load_content_briefs, "scoreSharedBrief")],
  ["post", "/r/:id/unlock", route, lazy(load_shares, "unlockClientReport")],
  ["get", "/r/:file{.+\\.pdf}", route, lazy(load_shares, "getClientReportPdf")],
  ["get", "/r/:id", route, lazy(load_shares, "getClientReport")],
  ["get", "/api/agency/clients", badgeRoute, lazy(load_agency, "listAgencyClients")],
  ["patch", "/api/agency/clients/:host", badgeRoute, lazy(load_agency, "updateAgencyClient")],
  ["get", "/api/agency/clients/:host/log", badgeRoute, lazy(load_agency, "getAgencyWorkLog")],
  ["post", "/api/agency/clients/:host/log", badgeRoute, lazy(load_agency, "addAgencyWorkNote")],
  ["post", "/api/agency/clients/:host/portal-users", badgeRoute, lazy(load_agency, "addPortalUser")],
  ["delete", "/api/agency/portal-users/:id", badgeRoute, lazy(load_agency, "removePortalUser")],
  ["get", "/api/agency/prospects", badgeRoute, lazy(load_agency, "listProspects")],
  ["post", "/api/agency/leads", badgeRoute, lazy(load_agency_leads, "findLeads")],
  ["post", "/api/agency/prospects", badgeRoute, lazy(load_agency, "startProspects")],
  ["get", "/api/agency/proposals", badgeRoute, lazy(load_agency, "listProposals")],
  ["delete", "/api/agency/proposals/:id", badgeRoute, lazy(load_agency, "revokeProposal")],
  ["put", "/api/agency/proposals/:id/answer", badgeRoute, lazy(load_agency, "answerProposal")],
  ["get", "/api/agency/widget", badgeRoute, lazy(load_agency, "getWidgetSettings")],
  ["put", "/api/agency/widget", badgeRoute, lazy(load_agency, "saveWidgetSettings")],
  ["get", "/p/:id", badgeRoute, lazy(load_agency, "showProposal")],
  ["all", "/portal", badgeRoute, lazy(load_agency, "clientPortal")],
  ["all", "/portal/*", badgeRoute, lazy(load_agency, "clientPortal")],
  ["put", "/api/agency/clients/:host/access", badgeRoute, lazy(load_agency_onboarding, "setClientAccess")],
  ["post", "/api/agency/intake-links", badgeRoute, lazy(load_agency_onboarding, "createIntakeLink")],
  ["delete", "/api/agency/intake-links/:id", badgeRoute, lazy(load_agency_onboarding, "revokeIntakeLink")],
  ["delete", "/api/agency/intake/:id", badgeRoute, lazy(load_agency_onboarding, "dismissIntake")],
  ["get", "/api/agency/sender", badgeRoute, lazy(load_agency_onboarding, "getSenderSettings")],
  ["put", "/api/agency/sender", badgeRoute, lazy(load_agency_onboarding, "saveSenderSettings")],
  ["post", "/api/agency/sender/verify", badgeRoute, lazy(load_agency_onboarding, "verifySender")],
  ["get", "/intake/:id", badgeRoute, lazy(load_agency_onboarding, "intakePage")],
  ["post", "/intake/:id", badgeRoute, lazy(load_agency_onboarding, "intakePage")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
