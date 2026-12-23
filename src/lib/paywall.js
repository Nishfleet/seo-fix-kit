import { useQuery } from "@tanstack/react-query";
import { PAYWALL_EXPERIMENTS, activeExperiments, applyPaywallParams } from "../../shared/paywall-experiments.js";
import { queryKeys } from "./queries.js";
import { fetchPaywallVariants } from "./public-requests.js";

const NO_PLANS = [];

export function usePaywallPlans(plans = NO_PLANS, surface = "pricing") {
  const running = activeExperiments(PAYWALL_EXPERIMENTS, surface).length > 0;
  const variants = useQuery({
    queryKey: queryKeys.paywallVariants(surface),
    queryFn: () => fetchPaywallVariants(surface),
    enabled: running,
    staleTime: Infinity,
    retry: false
  });
  const list = plans || NO_PLANS;
  if (!running || !variants.data?.experiments?.length) return list;
  return applyPaywallParams(list, Object.assign({}, ...variants.data.experiments.map((entry) => entry.params || {})));
}
