import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => error?.status !== 401 && error?.status !== 404 && failureCount < 1,
      refetchOnWindowFocus: false
    }
  }
});

/** @description True only until a query's first answer or first failure. `isPending` alone turns true again when a
 * failed query is asked again, so a gate built on it takes away the card that shows the error, which asks once more
 * as it mounts, without end. @param {{ isPending: boolean, errorUpdatedAt: number }} query */
export const awaitingFirstAnswer = (query) => query.isPending && !query.errorUpdatedAt;

export const queryKeys = {
  session: ["session"],
  pendingConnect: ["pending-connect"],
  account: ["account-summary"],
  accountSecurity: ["account-security"],
  accountRecovery: ["account-recovery"],
  ipAllowlist: ["ip-allowlist"],
  auditLog: ["audit-log"],
  reports: ["reports"],
  developer: ["developer"],
  emailPreferences: ["email-preferences"],
  pushSettings: ["push-settings"],
  savedViews: ["saved-views"],
  billing: ["billing-summary"],
  pricing: ["pricing-preview"],
  publicPlans: ["public-plans"],
  paywallVariants: (surface) => ["paywall-variants", surface],
  report: (id) => ["report", id],
  repairQueue: (id) => ["report", id, "repair-queue"],
  repairBoard: (id) => ["report", id, "repair-board"],
  comments: (id) => ["report", id, "comments"],
  tours: ["tours"],
  clientTools: (id) => ["report", id, "client-tools"],
  scoreBadge: (id) => ["report", id, "score-badge"],
  fixKit: (id) => ["report", id, "fix-kit"],
  auditWidget: ["audit-widget"],
  google: ["google"],
  googleProperties: ["google", "properties"],
  googlePlatforms: ["google-platforms"],
  bingWebmaster: ["bing-webmaster"],
  largeCrawls: ["large-crawls"],
  largeCrawl: (id) => ["large-crawls", id],
  fixPullRequests: (id) => ["report", id, "github-pr"],
  github: ["github"],
  cmsFixes: (id) => ["report", id, "cms-fixes"],
  powerLinks: (id) => ["report", id, "power-links"],
  proof: (id) => ["report", id, "proof"],
  localBaseline: (id) => ["report", id, "local-baseline"],
  aiVisibility: ["ai-visibility"],
  aiVisibilitySite: (id) => ["ai-visibility", id],
  aiVisibilityIdeas: (id) => ["ai-visibility", id, "ideas"],
  aiVisibilityTopics: (id) => ["ai-visibility", id, "topics"],
  aiConsensus: (id) => ["ai-visibility", id, "consensus"],
  aiFollowUps: (id) => ["ai-visibility", id, "follow-ups"],
  aiSearchPerformance: (host) => ["ai-search-performance", host],
  aiFixVerdicts: (host, day = "") => ["ai-visibility", "fix-verdicts", host, day]
};
