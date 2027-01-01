import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { rememberEmptyList, rememberedEmptyList } from "../../../lib/report-shape.js";
import StatusMessage from "../../../StatusMessage.jsx";
import { EmptyState, LoadError, SkeletonRows } from "../../../components/AppStates.jsx";
import { Icon } from "../../../components/Icon.jsx";
import { CopyButton } from "../../../components/CopyButton.jsx";
import { formatDate } from "../../../lib/format.js";
import { shortDate } from "../../../lib/look-date.js";
import { queryKeys } from "../../../lib/queries.js";
import { GhostView } from "../../../components/GhostView.jsx";
import { shownNextStepOn } from "../../../../shared/proposal-shown-day.js";
import { ConfirmButton } from "../../../components/ConfirmButton.jsx";
import { Link } from "../../../lib/router.jsx";
import { enc, get, send, KEYS, plural } from "./helpers.js";
import { BusyButton } from "../../../components/BusyButton.jsx";
import { handOnFocus } from "../../../lib/focus-revealed.js";
import { useRemovalFocus } from "../../../lib/use-removal-focus.js";
import { ReportMenu } from "../../report/ReportMenu.jsx";
import { toast } from "../../../lib/toast.js";

function nextStepLine(row) {
  if (row.answer === "yes") return "Client said yes";
  if (row.answer === "no") return "Client said no";
  if (!row.nextStepOn) return "";
  return row.followUpDue
    ? `Follow up: no answer by ${shortDate(row.nextStepOn)}`
    : `Next step by ${shortDate(row.nextStepOn)}`;
}

/** @description A proposal's date on one line: the status wraps before it, never inside it. */
const dayOf = (value) => <span className="agency-nl-day">{shortDate(value)}</span>;

function proposalStep(row) {
  const day = shownNextStepOn(row);
  if (row.answer === "yes") return "Client said yes";
  if (row.answer === "no") return "Client said no";
  if (!day) return null;
  return (
    <>
      {row.followUpDue ? "No answer by" : "Next step by"} {dayOf(day)}
    </>
  );
}

function ProposalPill({ row }) {
  if (row.answer === "yes") return <span className="agency-nl-pill agency-nl-pill-won">Won</span>;
  if (row.answer === "no") return <span className="agency-nl-pill agency-nl-pill-lost">Lost</span>;
  return row.followUpDue ? <span className="agency-nl-pill agency-nl-pill-due">Follow up</span> : null;
}

function ProposalStatus({ row, phone = false }) {
  const step = proposalStep(row);
  const due = <ProposalPill row={row} />;
  if (phone) {
    return (
      <span className="agency-nl-due">
        {due}
        {proposalSent(row)}
        {step && " · "}
        {step}
      </span>
    );
  }
  return (
    <>
      <span className="agency-nl-status">
        {due}
        <span>{proposalSent(row)}</span>
      </span>
      {step && <span className="agency-nl-due">{step}</span>}
    </>
  );
}

function proposalSent(row) {
  return (
    <>
      {row.firstViewedAt ? "Opened" : "Sent"} {dayOf(row.firstViewedAt || row.createdAt)}
    </>
  );
}

function FollowUpNote({ count }) {
  if (!count) return null;
  return (
    <StatusMessage tone="warning">
      {count === 1
        ? "1 proposal passed its next-step date with no answer. Follow up with the client, or mark their answer."
        : `${count} proposals passed their next-step date with no answer. Follow up with each client, or mark their answers.`}
    </StatusMessage>
  );
}

/** @param {boolean} [confirms] the new look says each finished action in a toast, with Undo for an answer */
function useProposalActions(confirms = false) {
  const queryClient = useQueryClient();
  const done = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.account });
    return queryClient.invalidateQueries({ queryKey: KEYS.proposals });
  };
  const revoke = useMutation({
    mutationFn: (/** @type {string} */ id) => send("DELETE", `/api/agency/proposals/${enc(id)}`),
    onSuccess: () => {
      if (confirms) toast("Proposal withdrawn.");
      return done();
    }
  });
  const answer = useMutation({
    mutationFn: (
      /** @type {{id: string, answer: string, title: string, previous?: string, undone?: boolean}} */ input
    ) => send("PUT", `/api/agency/proposals/${enc(input.id)}/answer`, { answer: input.answer }),
    onSuccess: (_, input) => {
      if (confirms) confirmAnswer(input, (next) => answer.mutate(next));
      return done();
    }
  });
  return { revoke, answer };
}

const ANSWERED = { yes: "marked as won", no: "marked as lost", "": "has no answer now" };

function confirmAnswer(input, change) {
  if (input.undone) {
    toast(`Put back the answer on “${input.title}”.`);
    return;
  }
  const back = { id: input.id, title: input.title, answer: input.previous || "", undone: true };
  toast(`“${input.title}” ${ANSWERED[input.answer]}.`, { undo: () => change(back) });
}

function AnswerButtons({ row, answer, className = undefined }) {
  const give = (next) => answer.mutate({ id: row.id, title: row.title, answer: next, previous: row.answer });
  if (row.answer) {
    return (
      <BusyButton
        ref={handOnFocus}
        className={className}
        disabled={answer.isPending}
        data-menu-close
        onClick={() => give("")}
        type="button"
      >
        Clear answer
      </BusyButton>
    );
  }
  return (
    <>
      <BusyButton
        ref={handOnFocus}
        className={className}
        disabled={answer.isPending}
        data-menu-close
        onClick={() => give("yes")}
        type="button"
      >
        Client said yes
      </BusyButton>
      <BusyButton
        ref={handOnFocus}
        className={className}
        disabled={answer.isPending}
        data-menu-close
        onClick={() => give("no")}
        type="button"
      >
        Client said no
      </BusyButton>
    </>
  );
}

export function ProposalsTab() {
  const proposals = useQuery({ queryKey: KEYS.proposals, queryFn: () => get("/api/agency/proposals") });
  const { revoke, answer } = useProposalActions();
  const rows = proposals.data?.proposals || [];
  if (proposals.isPending) return <SkeletonRows rows={2} label="Loading proposals" />;
  if (proposals.isError) return <LoadError error={proposals.error} onRetry={() => proposals.refetch()} />;
  if (!rows.length) {
    return (
      <EmptyState art="proposal" icon="file">
        No proposals yet. Open a report and use “Make a proposal” to turn its fixes into a priced plan with a booking
        link.
      </EmptyState>
    );
  }
  return (
    <section className="app-card" aria-labelledby="agency-proposals">
      <div className="app-card-head">
        <h2 id="agency-proposals">Proposals</h2>
      </div>
      <FollowUpNote count={proposals.data?.followUps || 0} />
      {answer.error && <StatusMessage tone="error">{answer.error.message}</StatusMessage>}
      <ul className="agency-list" aria-label="Proposals">
        {rows.map((row) => (
          <li ref={handOnFocus} key={row.id}>
            <span>
              <strong>{row.title}</strong>
              <span className="app-card-subtle">
                {row.clientName || row.host} · {row.price} {row.billing} · {row.items}{" "}
                {row.items === 1 ? "fix" : "fixes"}
              </span>
            </span>
            <span className="app-card-subtle">
              {row.firstViewedAt ? (
                <>{`Opened ${formatDate(row.firstViewedAt)}`}</>
              ) : (
                <>{`Sent ${formatDate(row.createdAt)}`}</>
              )}
              {nextStepLine(row) && (
                <span className={row.followUpDue ? "agency-follow-up" : undefined}>{` · ${nextStepLine(row)}`}</span>
              )}
            </span>
            <span className="agency-actions">
              <CopyButton className="text-button" label="Copy link" value={row.url} />
              <a className="text-button" href={`${row.url}?preview=1`} rel="noreferrer" target="_blank">
                Open
              </a>
              <AnswerButtons answer={answer} className="text-button" row={row} />
              <ConfirmButton
                confirmLabel="Withdraw proposal"
                label="Withdraw"
                onConfirm={() => revoke.mutate(row.id)}
              />
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ProposalsNew({ ghost = false }) {
  const proposals = useQuery({
    queryKey: KEYS.proposals,
    queryFn: () => get("/api/agency/proposals"),
    enabled: !ghost
  });
  const { revoke, answer } = useProposalActions(true);
  const pending = ghost || proposals.isPending;
  const [wasEmpty] = useState(() => rememberedEmptyList("proposals"));
  const loaded = proposals.data?.proposals;
  useEffect(() => {
    if (loaded) rememberEmptyList("proposals", !loaded.length);
  }, [loaded]);
  const rows = pending ? (wasEmpty ? [] : GHOST_PROPOSALS) : loaded || [];
  const noRowLeft = useRef(null);
  const removal = useRemovalFocus(
    rows.map((row) => row.id),
    noRowLeft
  );
  if (!pending && proposals.isError) return <LoadError error={proposals.error} onRetry={() => proposals.refetch()} />;
  if (!rows.length) {
    const empty = (
      <EmptyState
        action={
          <Link className="app-button-secondary" to="/beta/reports">
            Open a report
          </Link>
        }
        art="proposal"
        size="page"
        text="Use Make a proposal on a report to price its fixes."
        title="No proposals yet"
      />
    );
    return pending ? <GhostView label="Loading proposals">{empty}</GhostView> : empty;
  }
  const table = (
    <div className="agency-nl-scroll">
      <FollowUpNote count={proposals.data?.followUps || 0} />
      {revoke.error && <StatusMessage tone="error">{revoke.error.message}</StatusMessage>}
      {answer.error && <StatusMessage tone="error">{answer.error.message}</StatusMessage>}
      <table aria-label="Proposals" className="nl-table agency-nl-table agency-nl-proposals">
        <thead>
          <tr>
            <th className="agency-nl-client" scope="col">
              Proposal
            </th>
            <th scope="col">Client</th>
            <th className="nl-num" scope="col">
              Price
            </th>
            <th className="agency-nl-date" scope="col">
              Status
            </th>
            <th className="agency-nl-actions" scope="col">
              <span className="nl-visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr className="agency-nl-hoverrow" key={row.id}>
              <td className="agency-nl-client">
                <a className="agency-nl-link" href={`${row.url}?preview=1`} rel="noreferrer" target="_blank">
                  {row.title}
                </a>
                <span className="agency-nl-host">{`${plural(row.items, "fix", "fixes")} priced`}</span>
                <span className="agency-nl-phone-sub">
                  {`${row.clientName || row.host} · ${row.price} ${row.billing}`}
                  <ProposalStatus phone row={row} />
                </span>
              </td>
              <td className="agency-nl-cell-cut">{row.clientName || row.host}</td>
              <td className="nl-num">
                {row.price} <span className="agency-nl-muted">{row.billing}</span>
              </td>
              <td className="agency-nl-date">
                <ProposalStatus row={row} />
              </td>
              <td className="agency-nl-actions">
                <span className="agency-nl-rowactions">
                  <CopyButton className="text-button" label="Copy link" value={row.url} />
                  <ReportMenu
                    className="agency-nl-more"
                    panelClassName="agency-nl-menu"
                    summary={
                      <summary aria-label={`More for ${row.title}`} ref={removal.actionRef(row.id)}>
                        <Icon name="more" size={16} />
                      </summary>
                    }
                  >
                    <AnswerButtons answer={answer} row={row} />
                    <ConfirmButton
                      className="agency-nl-withdraw"
                      confirmLabel="Withdraw proposal"
                      disabled={revoke.isPending}
                      label="Withdraw"
                      onConfirm={() => {
                        removal.removing(row.id);
                        revoke.mutate(row.id);
                      }}
                    />
                  </ReportMenu>
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return pending ? <GhostView label="Loading proposals">{table}</GhostView> : table;
}

const GHOST_PROPOSALS = [1, 2, 3].map((id) => ({
  id: `ghost-${id}`,
  url: "",
  title: "Fix proposal",
  items: 3,
  clientName: "Client name",
  host: "client.example",
  price: "$500",
  billing: "once"
}));
