import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useFocusRequest } from "../../lib/use-focus-result.js";
import { newLookOn, wholePrice } from "../../lib/new-look.js";
import { repairSprintEligibilityFromProposals } from "../../../shared/offers.js";
import { apiErrorMessage, apiRequest } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { toast } from "../../lib/toast.js";
import { EarlyBird } from "../../components/EarlyBird.jsx";
import {
  fixPackCheckoutDisabled,
  fixPackCheckoutErrorOutcome,
  fixPackCheckoutOutcome,
  fixPackRepairTarget
} from "../../fix-pack-checkout.js";
import { monitoringCheckoutErrorOutcome, monitoringCheckoutOutcome } from "../../monitoring-checkout.js";
import { usePricingPreview } from "../../hooks/usePricingPreview.js";
import { FixKitIncludes } from "./FixKitPanel.jsx";
import { beforeAfterText, formatDate } from "../../lib/format.js";
import { proposalStatusLabel, checkoutHeading, checkoutMessage, repairStatusLabel } from "../../lib/labels.js";
import { proposalChoices, proposalStatuses } from "../../lib/repair-board.js";
import { useRepairBoard } from "./repair-board-data.js";
import { queryKeys } from "../../lib/queries.js";
import { loadRepairQueue, requestFixQuote, patchRepairProposalApproval } from "../../lib/requests.js";
import Sentence from "../../components/Sentence.jsx";
import { longDateTime } from "../../lib/look-date.js";
import { Link } from "../../lib/router.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";

/** @param {{ fixRequest?: Record<string, any> | null, checkoutReturned?: boolean, action?: import("react").ReactNode }} props */
export function FixRequestStatusPanel({ fixRequest, checkoutReturned, action = null }) {
  const status = fixRequest?.status || (checkoutReturned ? "checkout_created" : "new");
  const label = checkoutHeading(status, checkoutReturned, fixRequest?.statusLabel);
  const message = checkoutMessage(status, checkoutReturned);

  return (
    <section className={`fix-status-panel ${status}`}>
      <div>
        {!newLookOn() && <p className="beta-eyebrow">Fix Pack</p>}
        <h2>{label}</h2>
        <p>{message}</p>
      </div>
      {fixRequest && (
        <dl>
          {[
            ["Paid", fixRequest.paidAt],
            ["Started", fixRequest.inProgressAt],
            ["Delivered", fixRequest.deliveredAt],
            ["Expected by", fixRequest.dueAt],
            ["Next update", fixRequest.nextUpdateAt]
          ].map(
            ([label, date]) =>
              date && (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{newLookOn() ? longDateTime(date) : formatDate(date)}</dd>
                </div>
              )
          )}
          {fixRequest.customerNote && (
            <div>
              <dt>Note</dt>
              <dd>{fixRequest.customerNote}</dd>
            </div>
          )}
          {fixRequest.deliveryUrl && (
            <div>
              <dt>Delivery</dt>
              <dd>
                <a href={fixRequest.deliveryUrl} target="_blank" rel="noreferrer">
                  Open delivery link
                </a>
              </dd>
            </div>
          )}
          {fixRequest.finalReportPath && (
            <div>
              <dt>Final rerun</dt>
              <dd>
                <Link to={fixRequest.finalReportPath}>Open rerun report</Link>
              </dd>
            </div>
          )}
          {fixRequest.beforeAfterSummary && (
            <div>
              <dt>Before and after</dt>
              <dd>{beforeAfterText(fixRequest.beforeAfterSummary)}</dd>
            </div>
          )}
        </dl>
      )}
      {action}
    </section>
  );
}

export function RepairProposalPanel({ reportId, initialProposals, repairSprint }) {
  const queryClient = useQueryClient();
  const proposals = initialProposals;
  const board = useRepairBoard(reportId);
  const statusById = proposalStatuses(proposals, board.data?.issues);
  const [savingId, setSavingId] = useState("");
  const [decided, setDecided] = useState({ id: "", at: 0 });
  const summaryRefs = useRef(new Map());
  useFocusRequest(decided.id && decided, () => summaryRefs.current.get(decided.id)?.focus());
  const [sprintCheckoutStatus, setSprintCheckoutStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const [messageIsError, setMessageIsError] = useState(false);

  function showMessage(text, isError = false) {
    setMessage(text);
    setMessageIsError(isError);
  }

  async function updateProposal(proposal, action) {
    setSavingId(proposal.id);
    showMessage("");
    const result = await patchRepairProposalApproval(reportId, proposal.id, { action });
    setSavingId("");
    if (!result.ok) {
      showMessage(result.error || "That change didn’t save. Try again.", true);
      return;
    }
    queryClient.setQueryData(
      queryKeys.report(reportId),
      (/** @type {{ repairProposals?: any[] } | undefined} */ report) =>
        report?.repairProposals
          ? {
              ...report,
              repairProposals: report.repairProposals.map((item) => (item.id === proposal.id ? result.proposal : item))
            }
          : report
    );
    queryClient.invalidateQueries({ queryKey: queryKeys.report(reportId), exact: true });
    setSprintCheckoutStatus("idle");
    setDecided((current) => ({ id: proposal.id, at: current.at + 1 }));
    if (!newLookOn()) showMessage(action === "approve" ? "Repair approved." : "Repair dismissed.");
    else toast(action === "approve" ? "Repair approved." : "Repair ignored.");
  }

  async function startRepairSprintCheckout() {
    if (sprintCheckoutStatus === "submitting") return;
    setSprintCheckoutStatus("submitting");
    showMessage("");
    try {
      const { response, payload } = await apiRequest("/api/beta/repair-sprint-checkout", {
        method: "POST",
        body: { reportId }
      });
      if (!response.ok || !payload.ok) {
        throw new Error(apiErrorMessage(payload, "Repair Sprint checkout is unavailable.", ["error", "message"]));
      }
      const outcome = monitoringCheckoutOutcome(payload, { offerName: "Repair Sprint" });
      setSprintCheckoutStatus(outcome.status);
      showMessage(outcome.message, outcome.status === "error" || outcome.status === "unavailable");
      if (outcome.checkoutUrl) window.location.assign(outcome.checkoutUrl);
    } catch (error) {
      const outcome = monitoringCheckoutErrorOutcome(error, { offerName: "Repair Sprint" });
      setSprintCheckoutStatus(outcome.status);
      showMessage(outcome.message, true);
    }
  }

  const executableProposals = proposals.filter((proposal) => proposal.executionMode !== "unsupported");
  const executableCount = executableProposals.length;
  const approvedCount = executableProposals.filter((proposal) => statusById.get(proposal.id) === "approved").length;
  const currentRepairSprint = {
    ...repairSprint,
    ...repairSprintEligibilityFromProposals(proposals, repairSprint.hasPaidRequest ? { status: "paid" } : null, {
      checkoutReady: Boolean(repairSprint.checkoutReady || repairSprint.checkoutLive)
    })
  };

  const newLook = newLookOn();

  return (
    <section className="repair-proposal-panel">
      <div className="section-heading">
        <div>
          <p className="beta-eyebrow">Proposed fixes</p>
          <h2>Approve the fixes you want made</h2>
        </div>
        <div className="proposal-summary">
          <span>{`${approvedCount} approved`}</span>
          <span>{`${executableCount} supported`}</span>
          <span>{`${proposals.length} total`}</span>
        </div>
      </div>
      <div className={`repair-sprint-strip ${currentRepairSprint.status}`}>
        <div>
          <span className="status-pill">Repair Sprint</span>
          {currentRepairSprint.checkoutLive && <strong>Price shown at checkout</strong>}
        </div>
        <p>{currentRepairSprint.message}</p>
        {currentRepairSprint.checkoutLive && (
          <BusyButton
            className="action-link paid-action"
            disabled={sprintCheckoutStatus === "submitting"}
            onClick={startRepairSprintCheckout}
            type="button"
          >
            {sprintCheckoutStatus === "submitting" ? "Opening checkout…" : "Start Repair Sprint"}
          </BusyButton>
        )}
      </div>
      <StatusMessage tone={messageIsError ? "error" : "success"}>{message}</StatusMessage>
      <div className={newLook ? "repair-proposal-list repair-proposal-rows" : "repair-proposal-list"}>
        {proposals.map((proposal) => {
          const problem = statusById.get(proposal.id) || "open";
          const choices = proposalChoices(problem);
          const actions = newLook ? (
            <div className="proposal-actions">
              {choices.approve && proposal.executionMode !== "unsupported" && (
                <BusyButton
                  className="action-link paid-action"
                  disabled={savingId === proposal.id}
                  onClick={() => updateProposal(proposal, "approve")}
                  type="button"
                >
                  {savingId === proposal.id ? "Saving…" : "Approve"}
                </BusyButton>
              )}
              {choices.dismiss && (
                <BusyButton
                  className="action-link"
                  disabled={savingId === proposal.id}
                  onClick={() => updateProposal(proposal, "dismiss")}
                  type="button"
                >
                  Ignore
                </BusyButton>
              )}
            </div>
          ) : (
            <div className="proposal-actions">
              <BusyButton
                className="action-link paid-action"
                disabled={
                  savingId === proposal.id ||
                  proposal.approvalStatus === "approved" ||
                  proposal.executionMode === "unsupported"
                }
                onClick={() => updateProposal(proposal, "approve")}
                type="button"
              >
                {savingId === proposal.id ? "Saving…" : "Approve"}
              </BusyButton>
              <BusyButton
                className="action-link"
                disabled={savingId === proposal.id || proposal.approvalStatus === "dismissed"}
                onClick={() => updateProposal(proposal, "dismiss")}
                type="button"
              >
                Dismiss
              </BusyButton>
            </div>
          );
          const proof = (
            <dl className="proposal-proof">
              {proposal.proof?.evidence && (
                <div>
                  <dt>Evidence</dt>
                  <dd>{proposal.proof.evidence}</dd>
                </div>
              )}
              {proposal.acceptance?.length > 0 && (
                <div>
                  <dt>Done when</dt>
                  <dd>{proposal.acceptance[0]}</dd>
                </div>
              )}
              {proposal.proposal?.snippet && (
                <div>
                  <dt>Snippet</dt>
                  <dd>
                    {newLook ? (
                      <pre className="proposal-snippet">
                        <code>{proposal.proposal.snippet}</code>
                      </pre>
                    ) : (
                      <code>{proposal.proposal.snippet}</code>
                    )}
                  </dd>
                </div>
              )}
            </dl>
          );
          if (newLook) {
            return (
              <article className={`repair-proposal-row ${problem}`} key={proposal.id}>
                <details>
                  <summary
                    ref={(node) => {
                      if (node) summaryRefs.current.set(proposal.id, node);
                      else summaryRefs.current.delete(proposal.id);
                    }}
                  >
                    <span className="proposal-row-title">{proposal.issueTitle || proposal.generatedTitle}</span>
                    <span className="proposal-row-pills">
                      <span className="status-pill">{proposal.executionModeLabel || proposal.executionMode}</span>
                      {problem !== "open" && (
                        <span className={`status-pill ${problem}`}>{repairStatusLabel(problem)}</span>
                      )}
                      {proposal.deliveryStatus && proposal.deliveryStatus !== "draft" && (
                        <span className="status-pill">{proposalStatusLabel(proposal.deliveryStatus)}</span>
                      )}
                    </span>
                  </summary>
                  <div className="proposal-row-body">
                    {proposal.proposal?.fix && <p>{proposal.proposal.fix}</p>}
                    {proof}
                  </div>
                </details>
                {actions}
              </article>
            );
          }
          return (
            <article className={`repair-proposal-card ${proposal.approvalStatus}`} key={proposal.id}>
              <div className="proposal-card-main">
                <div>
                  <span className="status-pill">{proposal.executionModeLabel || proposal.executionMode}</span>
                  <span className="status-pill">{proposalStatusLabel(proposal.approvalStatus)}</span>
                  {proposal.deliveryStatus && (
                    <span className="status-pill">{proposalStatusLabel(proposal.deliveryStatus)}</span>
                  )}
                  <h3>{proposal.generatedTitle || proposal.issueTitle}</h3>
                  <p>{proposal.generatedSummary || proposal.proposal?.fix}</p>
                </div>
                {actions}
              </div>
              {proof}
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function FixQuotePanel({ report, hasPriorityFixes, compact = false }) {
  const [status, setStatus] = useState("idle");
  const [message, setMessage] = useState("");
  const pricing = usePricingPreview(hasPriorityFixes);
  const repairQueueQuery = useQuery({
    queryKey: queryKeys.repairQueue(report.id),
    queryFn: () => loadRepairQueue(report.id),
    enabled: Boolean(hasPriorityFixes && report.id)
  });
  const repairQueue = {
    status: repairQueueQuery.isLoading ? "loading" : repairQueueQuery.isError ? "error" : "idle",
    items: repairQueueQuery.data?.items || []
  };
  const selectedRepair = fixPackRepairTarget(report, repairQueue.items);
  const selectedRepairIsLive = selectedRepair?.source === "repair_queue";
  const checkoutDisabled = fixPackCheckoutDisabled({ hasPriorityFixes, pricingStatus: pricing.status, status });
  const priceLabel =
    pricing.status === "available"
      ? newLookOn()
        ? wholePrice(pricing.displayPrice)
        : pricing.displayPrice
      : pricing.status === "loading"
        ? "Loading price…"
        : "Price unavailable";

  const details = (
    <>
      {hasPriorityFixes && <EarlyBird offer={report.earlyBird} />}
      {hasPriorityFixes && (
        <div className={`price-preview ${pricing.status}`}>
          <strong>{priceLabel}</strong>
          <span>
            {pricing.status === "available"
              ? "One-time, for this report. Local tax included. Paid through Dodo Payments."
              : pricing.status === "loading"
                ? "Checking the current price."
                : "Checkout opens once the price loads."}
          </span>
        </div>
      )}
      <p>
        {hasPriorityFixes
          ? "Download every fix as files your developer or AI tool can use today. Then we go through the fixes with you and rerun the audit to show what got fixed. We don’t guarantee rankings or traffic."
          : "Rerun the audit after you change content or templates."}
      </p>
      {hasPriorityFixes && <FixKitIncludes reportId={report.id} />}
      {hasPriorityFixes && selectedRepair?.title && (
        <p className="quiet-note">
          {selectedRepairIsLive ? "Starts with" : "Top problem"}: {selectedRepair.title}
        </p>
      )}
      {hasPriorityFixes && repairQueue.status === "loading" && (
        <p className="quiet-note">Checking your repair queue…</p>
      )}
      {hasPriorityFixes && repairQueue.status === "error" && (
        <p className="quiet-note">Your repair queue didn’t load. Checkout will start with the first open problem.</p>
      )}
    </>
  );

  return (
    <aside className={`paid-panel${compact && hasPriorityFixes ? " paid-panel-line" : ""}`}>
      {compact && hasPriorityFixes ? (
        <div>
          <p className="paid-panel-lead">
            <strong>Your fix files come with the Fix Pack</strong>
            <span>{`${priceLabel}, one-time for this report.`}</span>
          </p>
          <details className="paid-panel-more">
            <summary>What you get</summary>
            {details}
          </details>
        </div>
      ) : (
        <div>
          <p className="beta-eyebrow">{hasPriorityFixes ? "Fix Pack" : "Next step"}</p>
          <h3>
            {hasPriorityFixes
              ? "Get every fix ready to ship, plus a guided repair pass"
              : "Nothing here needs a Fix Pack"}
          </h3>
          {details}
        </div>
      )}
      {hasPriorityFixes ? (
        <span className="checkout-action">
          <BusyButton
            className="action-link paid-action"
            disabled={checkoutDisabled}
            id={compact ? "fix-pack-buy" : undefined}
            onClick={async () => {
              setStatus("submitting");
              setMessage("");
              try {
                const result = await requestFixQuote(report.id, selectedRepairIsLive ? selectedRepair : null);
                const outcome = fixPackCheckoutOutcome(result);
                setStatus(outcome.status);
                setMessage(outcome.message);
                if (outcome.checkoutUrl) window.location.assign(outcome.checkoutUrl);
              } catch (error) {
                const outcome = fixPackCheckoutErrorOutcome(error);
                setStatus(outcome.status);
                setMessage(outcome.message);
              }
            }}
            type="button"
          >
            {status === "success" ? "Request sent" : status === "submitting" ? "Opening checkout…" : "Buy Fix Pack"}
          </BusyButton>
          {(message || pricing.status === "error") && (
            <small
              className={`checkout-message ${status === "error" || pricing.status === "error" ? "error" : status}`}
              role={status === "error" || pricing.status === "error" ? "alert" : "status"}
            >
              {message || pricing.message}
            </small>
          )}
          {pricing.status === "error" && (
            <Sentence
              as="small"
              className="checkout-message"
              text="{0} or email {1}"
              values={[
                <button className="action-link" key="r" onClick={() => pricing.reload()} type="button">
                  Reload price
                </button>,
                <a href="mailto:support@seofixkit.com" key="e">
                  support@seofixkit.com
                </a>
              ]}
            />
          )}
        </span>
      ) : null}
    </aside>
  );
}
