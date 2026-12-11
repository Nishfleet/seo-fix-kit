import { vendorCallBilled } from "../../shared/spend-budget.js";
import { routeOrder } from "../../shared/data-routes.js";

export class BudgetSpentError extends Error {}

export class RouteFailedError extends Error {
  constructor(type, failures) {
    super(failures.at(-1)?.message || `No ${type} provider is set up.`);
    this.failures = failures;
  }
}

const ROUTE_ENV = { serp: "SERP_ROUTE" };

export function routeProviders(env, type, available) {
  return routeOrder(type, env?.[ROUTE_ENV[type]]).filter((name) => available(name));
}

export async function routeCall(env, type, { available, supports = () => true, cost, attempt, allowance = null }) {
  const failures = [];
  for (const provider of routeProviders(env, type, available)) {
    if (!supports(provider)) continue;
    const price = cost(provider);
    if (allowance && !(await allowance.take(price, provider))) throw new BudgetSpentError("budget");
    try {
      const answer = await attempt(provider);
      return {
        provider,
        answer,
        ...(failures.length ? { fellBackFrom: failures.map((failure) => failure.provider) } : {})
      };
    } catch (error) {
      if (!vendorCallBilled(error)) allowance?.refund(price, provider);
      failures.push({ provider, message: String(error?.message || error).slice(0, 200) });
      console.error(`${type} provider ${provider} failed, trying the next one`, error);
    }
  }
  throw new RouteFailedError(type, failures);
}
