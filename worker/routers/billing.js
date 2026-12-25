import { lazy, route } from "../lib/route-kit.js";

const load_billing = () => import("../routes/billing.js");
const load_billing_account_billing = () => import("../routes/billing/account-billing.js");
const load_packaging = () => import("../routes/packaging.js");
const load_paywall = () => import("../routes/paywall.js");
const load_retention = () => import("../routes/retention.js");
const load_subscription_payments = () => import("../routes/subscription-payments.js");
const load_payment_reconcile = () => import("../lib/payment-reconcile.js");

const ROUTES = [
  ["post", "/api/beta/fix-request", lazy(load_billing, "requestFixPack")],
  ["post", "/api/beta/fix-request/check-payment", lazy(load_payment_reconcile, "checkFixPackPayment")],
  ["post", "/api/beta/monitoring-checkout", lazy(load_billing, "requestMonitoringCheckout")],
  ["post", "/api/beta/agency-checkout", lazy(load_billing, "requestAgencyCheckout")],
  ["post", "/api/beta/repair-sprint-checkout", lazy(load_billing, "requestRepairSprintCheckout")],
  ["get", "/api/pricing-preview", lazy(load_billing_account_billing, "getFixPackPricingPreview")],
  ["get", "/api/public-pricing", lazy(load_billing_account_billing, "getPublicPlanPricing")],
  ["get", "/api/paywall/variants", lazy(load_paywall, "getPaywallVariants")],
  ["get", "/api/billing/data-allowance", lazy(load_packaging, "getDataAllowance")],
  ["get", "/api/billing/extras", lazy(load_packaging, "getBillingExtras")],
  ["post", "/api/billing/addon-checkout", lazy(load_packaging, "requestAddonCheckout")],
  ["post", "/api/billing/nonprofit-request", lazy(load_packaging, "createNonprofitRequest")],
  ["get", "/api/billing/summary", lazy(load_billing_account_billing, "getBillingSummary")],
  ["post", "/api/billing/portal", lazy(load_billing_account_billing, "openBillingPortal")],
  ["get", "/api/billing/lifecycle", lazy(load_retention, "billingLifecycle")],
  ["get", "/api/billing/subscription-payments", lazy(load_subscription_payments, "subscriptionPayments")],
  ["get", "/api/billing/receipts/:paymentId", lazy(load_subscription_payments, "subscriptionReceipt")],
  ["post", "/api/billing/cancel", lazy(load_retention, "cancelPlan")],
  ["post", "/api/billing/save", lazy(load_retention, "acceptSaveOffer")],
  ["post", "/api/billing/keep", lazy(load_retention, "keepPlan")],
  ["post", "/api/billing/resume", lazy(load_retention, "resumePlan")]
];

export function register(app) {
  for (const [method, path, handler] of ROUTES) app[method](path, route(handler));
}
