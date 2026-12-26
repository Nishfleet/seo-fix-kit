import { vendorCallBilled } from "../../shared/spend-budget.js";
import { routeOrder } from "../../shared/data-routes.js";

export class BudgetSpentError extends Error {}

/** @typedef {{ provider: string, message: string }} RouteFailure */
/** @typedef {{ take(cost: number, vendor?: string): Promise<boolean>, refund(cost: number, vendor?: string): void }} RouteAllowance */

export class RouteFailedError extends Error {
  /** @param {string} type @param {RouteFailure[]} failures */
  constructor(type, failures) {
    super(failures.at(-1)?.message || `No ${type} provider is set up.`);
    this.failures = failures;
  }
}

const ROUTE_ENV = /** @type {Record<string, "SERP_ROUTE" | undefined>} */ ({ serp: "SERP_ROUTE" });

/** @param {Partial<Env> | null | undefined} env @param {string} type @param {(name: string) => boolean} available @returns {string[]} */
export function routeProviders(env, type, available) {
  const key = ROUTE_ENV[type];
  return routeOrder(type, key && env?.[key]).filter((/** @type {string} */ name) => available(name));
}

/** @template T
 * @param {Partial<Env> | null | undefined} env
 * @param {string} type
 * @param {{ available: (name: string) => boolean, supports?: (name: string) => boolean, cost: (name: string) => number, attempt: (name: string) => Promise<T>, allowance?: RouteAllowance | null }} route
 * @returns {Promise<{ provider: string, answer: T, fellBackFrom?: string[] }>} */
export async function routeCall(env, type, { available, supports = () => true, cost, attempt, allowance = null }) {
  /** @type {RouteFailure[]} */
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
      failures.push({
        provider,
        message: String(/** @type {{ message?: unknown } | null} */ (error)?.message || error).slice(0, 200)
      });
      console.error(`${type} provider ${provider} failed, trying the next one`, error);
    }
  }
  throw new RouteFailedError(type, failures);
}
