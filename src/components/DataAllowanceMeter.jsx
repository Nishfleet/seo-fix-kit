import "./data-allowance.css";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "../api.js";
import { newLookOn } from "../lib/new-look.js";

const dataAllowanceKey = ["data-allowance"];

const fetchDataAllowance = async () =>
  (await apiFetch("/api/billing/data-allowance", { fallbackError: "Usage didn’t load." })).allowance;

/** @param {number | string | null | undefined} amount */
export function dollars(amount) {
  const cents = Math.round(Number(amount || 0) * 100);
  const digits = cents % 100 ? 2 : 0;
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

const usd = (value) => (newLookOn() ? dollars(value) : `$${Number(value || 0).toFixed(2)}`);

const onDay = (iso) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "long", timeZone: "UTC" }) : "";

const atTime = (iso) =>
  iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "";

function allowanceNote(allowance) {
  if (allowance?.pausedUntil)
    return `Paused until ${atTime(allowance.pausedUntil)} after unusually heavy use today, so a fault can’t use up your month. Everything picks up again then.`;
  const resets = onDay(allowance?.resetsOn);
  if (allowance?.level === "full")
    return resets
      ? `All used. Rank checks, AI answers, research, competitor ads and AI drafts pause until ${resets}, or until you add data credits.`
      : "All used. Rank checks, AI answers, research, competitor ads and AI drafts pause until the 1st of next month, or until you add data credits.";
  if (allowance?.level === "warn")
    return "You’ve used over 80%. Rank checks, AI answers, research, competitor ads and AI drafts pause when it runs out.";
  return "";
}

export function DataAllowanceBar({ allowance, compact = false }) {
  if (!allowance || allowance.level === "none") return null;
  const note = allowanceNote(allowance);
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
        <p
          className="data-allowance-note"
          role={allowance.level === "full" || allowance.pausedUntil ? "alert" : undefined}
        >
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
