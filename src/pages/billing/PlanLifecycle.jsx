import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { shortDate } from "../../lib/look-date.js";
import { newLookOn } from "../../lib/new-look.js";
import "./plan-lifecycle.css";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { focusRevealed } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const formatDate = (value) =>
  !value
    ? ""
    : newLookOn()
      ? shortDate(value)
      : new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));

const LIFECYCLE_KEY = ["billing-lifecycle"];

async function post(path, body = {}) {
  const { response, payload } = await apiRequest(path, {
    method: "POST",
    credentials: "include",
    headers: { accept: "application/json" },
    body
  });
  if (!response.ok) throw new Error(apiErrorMessage(payload, "That didn’t work. Try again.", ["error"]));
  return payload;
}

async function fetchLifecycle() {
  const { response, payload } = await apiRequest("/api/billing/lifecycle?live=1", { credentials: "include" });
  if (!response.ok) throw new Error(apiErrorMessage(payload, "Plan details didn’t load.", ["error"]));
  return payload;
}

const monthsLabel = (months) => `${months} month${months === 1 ? "" : "s"}`;

function SaveOffer({ offer, plan, pauseMonths, reason, onSaved }) {
  const [months, setMonths] = useState(1);
  const save = useMutation({
    mutationFn: () => post("/api/billing/save", { offer: offer.kind, reason, months }),
    onSuccess: onSaved
  });
  const copy = {
    pause: {
      title: "Pause instead",
      text: `Take a break from ${plan.name}. You won’t be charged, reports you made stay readable, and it resumes on its own.`,
      action: `Pause for ${monthsLabel(months)}`
    },
    downgrade: {
      title: "Switch to Pro instead",
      text: "Keep every report unlocked, weekly checks and AI answer tracking for less. Client branding and the audit widget turn off. The switch happens at your next renewal, so nothing changes until then.",
      action: "Switch to Pro"
    },
    yearly: {
      title: "Pay yearly instead",
      text: "Pay once a year for less than twelve monthly payments. The switch happens at your next renewal, and you see the yearly price under Manage billing.",
      action: "Switch to yearly"
    },
    discount: {
      title: `Stay for ${offer.percent}% off`,
      text: `Your next payment is ${offer.percent}% off. Nothing else changes.`,
      action: `Take ${offer.percent}% off`
    }
  }[offer.kind];
  return (
    <div className="plan-offer" aria-live="polite">
      <p>
        <strong>{copy.title}.</strong> {copy.text}
      </p>
      {offer.kind === "pause" && (
        <div className="plan-offer-months" role="group" aria-label="Pause length">
          {pauseMonths.map((value) => (
            <button
              aria-pressed={months === value}
              className="app-button-secondary"
              key={value}
              onClick={() => setMonths(value)}
              type="button"
            >
              {monthsLabel(value)}
            </button>
          ))}
        </div>
      )}
      <div>
        <BusyButton className="app-button" disabled={save.isPending} onClick={() => save.mutate()} type="button">
          {save.isPending ? "Saving…" : copy.action}
        </BusyButton>
      </div>
      {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
    </div>
  );
}

function HelpOffer({ topic }) {
  if (topic === "effort") {
    return (
      <div className="plan-offer" aria-live="polite">
        <p>
          <strong>We can do the work for you.</strong> Tell support which fixes are stuck and we’ll help you apply them.{" "}
          {newLookOn()
            ? "A fix pack includes a repair pass where we make the fixes for one report."
            : "A Fix Pack includes a repair pass where we make the fixes for one report."}
        </p>
        <ul className="plan-offer-links">
          <li>
            <a href="/support">Ask support for help</a>
          </li>
          <li>
            <a href="/pricing">{newLookOn() ? "How fix packs work" : "How Fix Packs work"}</a>
          </li>
        </ul>
      </div>
    );
  }
  if (topic === "risk") {
    return (
      <div className="plan-offer" aria-live="polite">
        <p>
          <strong>Nothing changes on your site without you.</strong> Every CMS change is previewed first, applies only
          when you approve it, and can be undone. If a result looks wrong, tell support and we’ll check it.
        </p>
        <ul className="plan-offer-links">
          <li>
            <a href="/docs/cms-fixes">How preview and undo work</a>
          </li>
          <li>
            <a href="/terms#refunds">Refund terms</a>
          </li>
          <li>
            <a href="/support">Ask support about a result</a>
          </li>
        </ul>
      </div>
    );
  }
  return (
    <div className="plan-offer" aria-live="polite">
      <p>
        <strong>Tell us what would make it worth it.</strong> We ship changes every week, so what you need may already
        be there. If it isn’t, support reads every message.
      </p>
      <ul className="plan-offer-links">
        <li>
          <a href="/changelog">See what’s new</a>
        </li>
        <li>
          <a href="/support">Tell support what you need</a>
        </li>
      </ul>
    </div>
  );
}

function CancelPanel({ data, onClose, onDone }) {
  const { plan, reasons = [], saveOffers = {}, pauseMonths = [], graceDays } = data;
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const offer = reason ? saveOffers[reason] || null : null;
  const shopify = plan.provider === "shopify";
  const cancel = useMutation({
    mutationFn: () =>
      post("/api/billing/cancel", {
        reason: reason || null,
        comment,
        offerShown: offer ? (offer.kind === "help" ? `help_${offer.topic}` : offer.kind) : ""
      }),
    onSuccess: (result) =>
      onDone(
        shopify ? (
          <>
            Cancelled. {plan.name} has ended and Shopify won’t charge you again. The unused days come back as credit on
            your next Shopify bill. We’ve emailed you a confirmation.
          </>
        ) : plan.status === "paused" ? (
          <>Cancelled. {plan.name} has ended and won’t restart. We’ve emailed you a confirmation.</>
        ) : (
          <>
            Cancelled. {plan.name} stays on
            {result.endsAt ? <> until {formatDate(result.endsAt)}</> : " until the end of the period you paid for"} and
            won’t renew. We’ve emailed you a confirmation.
          </>
        )
      )
  });
  const until = plan.renewsAt ? <> until {formatDate(plan.renewsAt)}</> : " until the end of the period you paid for";
  const held = busyControl(cancel.isPending);
  return (
    <form
      aria-labelledby="plan-cancel-title"
      className="plan-cancel"
      onSubmit={(event) => {
        event.preventDefault();
        cancel.mutate();
      }}
    >
      <h3 id="plan-cancel-title" ref={focusRevealed} tabIndex={-1}>
        Cancel {plan.name}?
      </h3>
      <p>
        {shopify ? (
          `Shopify stops the charge now, so ${plan.name} ends straight away. Shopify credits the unused days to your next Shopify bill.`
        ) : plan.status === "paused" ? (
          `Your paused plan ends now and won’t restart.`
        ) : (
          <>You keep everything{until}, and you won’t be charged again.</>
        )}{" "}
        After that, reports you made on the plan stay readable for {graceDays} {forCount(graceDays, "day", "days")}.
      </p>
      <fieldset>
        <legend>What’s the main reason? (optional)</legend>
        {reasons.map((item) => (
          <label className="plan-cancel-reason" key={item.value}>
            <input
              checked={reason === item.value}
              name="cancel-reason"
              onChange={() => setReason(item.value)}
              type="radio"
              value={item.value}
              {...held}
            />
            {item.label}
          </label>
        ))}
      </fieldset>
      {offer?.kind === "help" && <HelpOffer key={`${reason}-help`} topic={offer.topic} />}
      {offer && offer.kind !== "help" && (
        <SaveOffer
          key={`${reason}-${offer.kind}`}
          offer={offer}
          onSaved={(result) =>
            onDone(
              result.offer === "pause" ? (
                <>Paused until {formatDate(result.resumeAt)}. You won’t be charged until then.</>
              ) : result.offer === "downgrade" ? (
                "Done. You move to Pro at your next renewal, and keep Agency Workspace until then."
              ) : result.offer === "yearly" ? (
                "Done. You move to yearly billing at your next renewal."
              ) : (
                "Done. Your next payment is discounted."
              )
            )
          }
          pauseMonths={pauseMonths}
          plan={plan}
          reason={reason}
        />
      )}
      <label htmlFor="plan-cancel-comment">Anything we should know? (optional)</label>
      <textarea
        id="plan-cancel-comment"
        maxLength={1000}
        onChange={(event) => setComment(event.target.value)}
        rows={3}
        value={comment}
        {...held}
      />
      <div className="plan-cancel-actions">
        <BusyButton className="danger-button" disabled={cancel.isPending} type="submit">
          {cancel.isPending ? "Cancelling…" : <>Cancel {plan.name}</>}
        </BusyButton>
        <button className="app-button-secondary" onClick={onClose} type="button">
          Keep my plan
        </button>
      </div>
      {cancel.isError && <StatusMessage tone="error">{cancel.error.message}</StatusMessage>}
    </form>
  );
}

const wholeAmount = (amount) => String(amount || "").replace(/\.00(?=\D*$)/, "");

/** @param {{ manage?: import("react").ReactNode, note?: string, trialEndsAt?: string }} props */
export function PlanCard({ manage = null, note = "", trialEndsAt = "" }) {
  const queryClient = useQueryClient();
  const lifecycle = useQuery({ queryKey: LIFECYCLE_KEY, queryFn: fetchLifecycle });
  const [open, setOpen] = useState(false);
  const cancelOpener = useFocusWhenGone(open);
  const [notice, setNotice] = useState("");
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: LIFECYCLE_KEY });
    queryClient.invalidateQueries({ queryKey: ["billing-summary"] });
  };
  const done = (message) => {
    setOpen(false);
    setNotice(message);
    refresh();
  };
  const keep = useMutation({
    mutationFn: () => post("/api/billing/keep"),
    onSuccess: () => done("Your plan will renew as usual.")
  });
  const resume = useMutation({
    mutationFn: () => post("/api/billing/resume"),
    onSuccess: () => done("Resumed. Your plan is back on.")
  });
  const data = lifecycle.data;
  const plan = data?.plan;
  if (!plan) return manage;
  const per = plan.interval === "year" ? "a year" : "a month";
  const price = plan.amount ? `${wholeAmount(plan.amount)} ${per}` : "";
  const ending = plan.status === "active" && plan.cancelAtPeriodEnd;
  const paused = plan.status === "paused";
  const state = paused
    ? `Paused${data.paused?.resumeAt ? ` until ${shortDate(data.paused.resumeAt)}` : ""}. You’re not being charged.`
    : ending
      ? `Cancelled. Stays on${plan.renewsAt ? ` until ${shortDate(plan.renewsAt)}` : ""}, then won’t renew.`
      : trialEndsAt
        ? `Free trial ends ${shortDate(trialEndsAt)}. Cancel before then and you pay nothing.`
        : plan.scheduledChange
          ? `Moves to ${plan.scheduledChange.name}${plan.scheduledChange.interval === "year" ? " (yearly)" : ""} on ${shortDate(plan.scheduledChange.effectiveAt)}.`
          : plan.provider === "shopify"
            ? `Billed on your Shopify bill${plan.renewsAt ? `. Next charge ${shortDate(plan.renewsAt)}` : ""}.`
            : plan.renewsAt
              ? `Renews ${shortDate(plan.renewsAt)}.`
              : "Renews automatically.";
  const failed = keep.error || resume.error;
  return (
    <div className="plan-card">
      <div className="plan-card-top">
        <strong>{plan.name}</strong>
        {price && <span className="plan-card-price">{price}</span>}
      </div>
      <p className="plan-card-state">{state}</p>
      {!open && (
        <div className="plan-card-actions">
          {ending ? (
            <BusyButton className="app-button" disabled={keep.isPending} onClick={() => keep.mutate()} type="button">
              {keep.isPending ? "Saving…" : "Keep my plan"}
            </BusyButton>
          ) : paused && plan.resumable ? (
            <BusyButton
              className="app-button"
              disabled={resume.isPending}
              onClick={() => resume.mutate()}
              type="button"
            >
              {resume.isPending ? "Resuming…" : "Resume now"}
            </BusyButton>
          ) : null}
          {manage}
          {plan.cancellable && !ending && (
            <button
              className="text-button plan-card-cancel"
              ref={cancelOpener}
              onClick={() => setOpen(true)}
              type="button"
            >
              Cancel plan
            </button>
          )}
        </div>
      )}
      {note && !open && <p className="plan-card-note">{note}</p>}
      {open && <CancelPanel data={data} onClose={() => setOpen(false)} onDone={done} />}
      <StatusMessage tone="success">{notice}</StatusMessage>
      {failed && <StatusMessage tone="error">{failed.message}</StatusMessage>}
    </div>
  );
}

export function PlanLifecycle() {
  const queryClient = useQueryClient();
  const lifecycle = useQuery({ queryKey: LIFECYCLE_KEY, queryFn: fetchLifecycle });
  const [open, setOpen] = useState(false);
  const cancelOpener = useFocusWhenGone(open);
  const [notice, setNotice] = useState("");
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: LIFECYCLE_KEY });
    queryClient.invalidateQueries({ queryKey: ["billing-summary"] });
  };
  const done = (message) => {
    setOpen(false);
    setNotice(message);
    refresh();
  };
  const keep = useMutation({
    mutationFn: () => post("/api/billing/keep"),
    onSuccess: () => done("Your plan will renew as usual.")
  });
  const resume = useMutation({
    mutationFn: () => post("/api/billing/resume"),
    onSuccess: () => done("Resumed. Your plan is back on.")
  });
  const data = lifecycle.data;
  const plan = data?.plan;
  if (!plan) return null;
  const cadence = plan.interval === "year" ? "yearly" : "monthly";
  const renewText =
    plan.provider === "shopify" ? (
      <>
        Billed {cadence} on your Shopify bill{plan.renewsAt ? <>. Next charge {formatDate(plan.renewsAt)}</> : ""}.
      </>
    ) : plan.renewsAt ? (
      <>
        Renews {cadence} on {formatDate(plan.renewsAt)}
        {plan.amount ? <> for {plan.amount}</> : ""}.
      </>
    ) : (
      <>Renews {cadence}.</>
    );
  const failed = keep.error || resume.error;
  return (
    <div className="plan-lifecycle">
      {plan.status === "paused" && (
        <p className="plan-lifecycle-line">
          <span>
            {plan.name} is paused{data.paused?.resumeAt ? <> until {formatDate(data.paused.resumeAt)}</> : ""}. You’re
            not being charged, and reports you made on the plan stay readable.
          </span>
          {plan.resumable && (
            <BusyButton
              className="app-button"
              disabled={resume.isPending}
              onClick={() => resume.mutate()}
              type="button"
            >
              {resume.isPending ? "Resuming…" : "Resume now"}
            </BusyButton>
          )}
        </p>
      )}
      {plan.status === "active" && plan.cancelAtPeriodEnd && (
        <p className="plan-lifecycle-line">
          <span>
            Cancelled. {plan.name} stays on{plan.renewsAt ? <> until {formatDate(plan.renewsAt)}</> : ""} and won’t
            renew.
          </span>
          <BusyButton className="app-button" disabled={keep.isPending} onClick={() => keep.mutate()} type="button">
            {keep.isPending ? "Saving…" : "Keep my plan"}
          </BusyButton>
        </p>
      )}
      {plan.status === "active" && !plan.cancelAtPeriodEnd && !open && (
        <p className="plan-lifecycle-line">
          <span>
            {plan.scheduledChange ? (
              <>
                Moves to {plan.scheduledChange.name}
                {plan.scheduledChange.interval === "year" ? " (yearly)" : ""} on{" "}
                {formatDate(plan.scheduledChange.effectiveAt)}.
              </>
            ) : (
              renewText
            )}
          </span>
          {plan.cancellable && (
            <button className="text-button" onClick={() => setOpen(true)} ref={cancelOpener} type="button">
              Cancel plan
            </button>
          )}
        </p>
      )}
      {plan.status === "paused" && plan.cancellable && !open && (
        <p className="plan-lifecycle-line">
          <span />
          <button className="text-button" onClick={() => setOpen(true)} ref={cancelOpener} type="button">
            Cancel plan
          </button>
        </p>
      )}
      {open && <CancelPanel data={data} onClose={() => setOpen(false)} onDone={done} />}
      <StatusMessage tone="success">{notice}</StatusMessage>
      {failed && <StatusMessage tone="error">{failed.message}</StatusMessage>}
    </div>
  );
}
