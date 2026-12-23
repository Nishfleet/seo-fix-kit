import { loadReportBranding, loadReportDomains, loadReportShares } from "../../lib/requests.js";

export async function fetchClientTools(reportId) {
  const [brandingPayload, sharesPayload, domainsPayload] = await Promise.all([
    loadReportBranding(),
    loadReportShares(reportId).catch((error) => {
      if (error?.payload?.code === "PLAN_REQUIRED") return { shares: [], paused: true };
      throw error;
    }),
    loadReportDomains()
  ]);
  return {
    unlocked: brandingPayload.unlocked !== false,
    branding: brandingPayload.branding || {},
    shares: sharesPayload.shares || [],
    paused: sharesPayload.paused === true,
    domains: domainsPayload.domains || [],
    domainsEnabled: domainsPayload.enabled !== false || (domainsPayload.domains || []).length > 0,
    agencyActive: sharesPayload.agencyWorkspace?.status === "active",
    clientName: String(sharesPayload.clientName || "")
  };
}
