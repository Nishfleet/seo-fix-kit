import "./data-allowance.css";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../api.js";

const dataAllowanceKey = ["data-allowance"];

const fetchDataAllowance = async () =>
  (await apiFetch("/api/billing/data-allowance", { fallbackError: "Usage didn’t load." })).allowance;

const usd = (value) => `$${Number(value || 0).toFixed(2)}`;

const NOTES = {
  warn: "You’ve used over 80%. Rank checks, AI answers, research, competitor ads and AI drafts pause when it runs out.",
  full: "All used. Rank checks, AI answers, research, competitor ads and AI drafts pause until the 1st of next month."
};

export function DataAllowanceBar({ allowance, compact = false }) {
  if (!allowance || allowance.level === "none") return null;
  const note = NOTES[allowance.level];
  return (
    <div className={`data-allowance${compact ? " data-allowance-compact" : ""}`} data-level={allowance.level}>
      <div className="data-allowance-row">
        <span>Paid data this month</span>
        <strong>
          {usd(allowance.spentUsd)} of {usd(allowance.totalUsd)}
        </strong>
      </div>
      <div
        aria-label="Paid data used this month"
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={allowance.percent}
        className="data-allowance-track"
        role="progressbar"
      >
        <span style={{ width: `${allowance.percent}%` }} />
      </div>
      {note && (
        <p className="data-allowance-note" role={allowance.level === "full" ? "alert" : undefined}>
          {note}
        </p>
      )}
      {!compact && allowance.creditsUsd > 0 && (
        <p className="data-allowance-note">Includes {usd(allowance.creditsUsd)} of top-ups bought this month.</p>
      )}
    </div>
  );
}

export default function DataAllowanceMeter({ compact = true }) {
  const query = useQuery({ queryKey: dataAllowanceKey, queryFn: fetchDataAllowance, retry: false });
  return <DataAllowanceBar allowance={query.data} compact={compact} />;
}
