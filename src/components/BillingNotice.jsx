import { useMutation, useQuery } from "@tanstack/react-query";
import { apiErrorMessage, apiRequest } from "../api.js";
import { Link } from "../lib/router.jsx";
import { shortDate } from "../lib/look-date.js";
import { useNewLook } from "../lib/new-look.js";
import "./billing-notice.css";
import { BusyButton } from "./BusyButton.jsx";

const formatDate = (value) =>
  value ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)) : "";

async function fetchNotice() {
  const { response, payload } = await apiRequest("/api/billing/lifecycle", { credentials: "include" });
  return response.ok ? payload : null;
}

async function openPortal() {
  const { response, payload } = await apiRequest("/api/billing/portal", {
    method: "POST",
    credentials: "include",
    headers: { accept: "application/json" },
    body: {}
  });
  if (!response.ok || !payload.url)
    throw new Error(apiErrorMessage(payload, "The billing page didn’t open.", ["error"]));
  window.location.href = payload.url;
}

export function BillingNotice() {
  const notice = useQuery({ queryKey: ["billing-lifecycle", "notice"], queryFn: fetchNotice, staleTime: 300_000 });
  const portal = useMutation({ mutationFn: openPortal });
  const look = useNewLook();
  const dateText = look ? shortDate : formatDate;
  const issue = notice.data?.issue;
  const paused = notice.data?.paused;
  if (issue) {
    const onHold = issue.state !== "past_due";
    const shopify = issue.provider === "shopify";
    return (
      <div className="billing-notice" role="alert">
        <p>
          <strong>Your {issue.name} payment didn’t go through.</strong>{" "}
          {shopify
            ? "Shopify paused your plan because the store’s Shopify bill is unpaid. Pay it in Shopify and your plan picks up where it left off."
            : onHold
              ? "Your plan is on hold. Update your card and it picks up where it left off."
              : "We’ll retry the card. Update it now to keep your plan on."}
          {portal.isError ? ` ${portal.error.message}` : ""}
        </p>
        <BusyButton
          className={look ? "app-button-secondary" : "app-button"}
          disabled={portal.isPending}
          onClick={() => portal.mutate()}
          type="button"
        >
          {portal.isPending
            ? "Opening…"
            : portal.isError
              ? "Try again"
              : shopify
                ? "Open Shopify billing"
                : "Update card"}
        </BusyButton>
      </div>
    );
  }
  if (paused) {
    return (
      <div className="billing-notice" role="status">
        <p>
          <strong>
            {paused.name} is paused{paused.resumeAt ? <> until {dateText(paused.resumeAt)}</> : ""}.
          </strong>{" "}
          Reports you made on the plan stay readable.
        </p>
        <Link className="app-button-secondary" to="/beta/billing">
          Manage plan
        </Link>
      </div>
    );
  }
  return null;
}
