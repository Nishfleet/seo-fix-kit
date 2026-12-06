import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { safeHostnameLabel } from "../../lib/format.js";
import { PROPOSAL_CURRENCIES } from "../../../shared/agency-constants.js";
import "../beta/agency.css";

const enc = encodeURIComponent;

export default function AgencyKitPanel({ report }) {
  return (
    <>
      {report.auditTemplate?.label && (
        <p className="app-card-subtle">
          Scope: {report.auditTemplate.label}. {report.auditTemplate.focusFindings} of the problems are in its focus
          areas ({report.auditTemplate.focusAreas.join(", ")}).
        </p>
      )}
      <PeerCard reportId={report.id} />
      <SummaryCard reportId={report.id} />
      <ProposalCard report={report} />
    </>
  );
}

function SummaryCard({ reportId }) {
  const [language, setLanguage] = useState("en");
  const key = ["report", reportId, "client-summary", language];
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiFetch(`/api/reports/${enc(reportId)}/client-summary?language=${language}`)
  });
  const write = useMutation({
    mutationFn: () =>
      apiFetch(`/api/reports/${enc(reportId)}/client-summary`, {
        method: "POST",
        body: { language },
        fallbackError: "The summary didn’t finish. Try again."
      }),
    onSuccess: (data) => queryClient.setQueryData(key, data)
  });
  const data = query.data;
  if (!data?.unlocked) return null;
  const summary = data.summary;
  return (
    <section className="app-card" aria-labelledby="client-summary-title">
      <div className="app-card-head">
        <div>
          <h2 id="client-summary-title">Client summary</h2>
          <p className="app-card-subtle">
            Wins, problems and next steps in plain words, in your client’s language. It shows at the top of the client
            link and in their portal.
          </p>
        </div>
      </div>
      <div className="agency-row">
        <select aria-label="Summary language" onChange={(event) => setLanguage(event.target.value)} value={language}>
          {Object.entries(data.languages).map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
        <button
          className="app-button"
          disabled={write.isPending || !data.enabled}
          onClick={() => write.mutate()}
          type="button"
        >
          {write.isPending ? "Writing…" : summary ? "Write it again" : "Write summary"}
        </button>
      </div>
      {!data.enabled && <StatusMessage tone="info">Summaries aren’t switched on yet.</StatusMessage>}
      {write.error && <StatusMessage tone="error">{write.error.message}</StatusMessage>}
      {summary && (
        <div className="agency-summary">
          <p>
            <strong>{summary.headline}</strong>
          </p>
          {[
            [summary.labels.wins, summary.wins],
            [summary.labels.problems, summary.problems],
            [summary.labels.nextSteps, summary.nextSteps]
          ]
            .filter(([, items]) => items.length)
            .map(([label, items]) => (
              <div key={label}>
                <h3>{label}</h3>
                <ul>
                  {items.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}

function ProposalCard({ report }) {
  const plan = [...new Map((report.repairPlan || []).map((item) => [item.title, item])).values()].slice(0, 30);
  const [picked, setPicked] = useState(() => new Set(plan.slice(0, 5).map((item) => item.title)));
  const [form, setForm] = useState({
    title: "SEO repair plan",
    clientName: safeHostnameLabel(report.url),
    price: "",
    currency: "USD",
    billing: "once",
    bookingUrl: "",
    note: ""
  });
  const create = useMutation({
    mutationFn: () =>
      apiFetch(`/api/reports/${enc(report.id)}/proposals`, {
        method: "POST",
        body: { ...form, price: Number(form.price), items: [...picked] },
        fallbackError: "The proposal wasn’t created. Try again."
      })
  });
  if (!plan.length) return null;
  const field = (name) => ({
    value: form[name],
    onChange: (event) => setForm((current) => ({ ...current, [name]: event.target.value }))
  });
  const toggle = (title) =>
    setPicked((current) => {
      const next = new Set(current);
      if (next.has(title)) next.delete(title);
      else next.add(title);
      return next;
    });
  const proposal = create.data?.proposal;
  return (
    <section className="app-card" aria-labelledby="proposal-title">
      <div className="app-card-head">
        <div>
          <h2 id="proposal-title">Make a proposal</h2>
          <p className="app-card-subtle">
            Turn these fixes into a priced plan your client can open, with the score they get after the work and a link
            to book a call. You get an email when they open it.
          </p>
        </div>
      </div>
      <form
        className="agency-form"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        <div className="agency-fields">
          <div>
            <label htmlFor="proposal-name">Title</label>
            <input id="proposal-name" maxLength={120} required {...field("title")} />
          </div>
          <div>
            <label htmlFor="proposal-client">Client</label>
            <input id="proposal-client" maxLength={120} {...field("clientName")} />
          </div>
          <div>
            <label htmlFor="proposal-price">Price</label>
            <input
              id="proposal-price"
              inputMode="decimal"
              min="1"
              required
              step="any"
              type="number"
              {...field("price")}
            />
          </div>
          <div>
            <label htmlFor="proposal-currency">Currency</label>
            <select id="proposal-currency" {...field("currency")}>
              {PROPOSAL_CURRENCIES.map((code) => (
                <option key={code}>{code}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="proposal-billing">Billing</label>
            <select id="proposal-billing" {...field("billing")}>
              <option value="once">One-time</option>
              <option value="month">Per month</option>
            </select>
          </div>
          <div>
            <label htmlFor="proposal-booking">Booking link</label>
            <input id="proposal-booking" placeholder="https://cal.com/you" type="url" {...field("bookingUrl")} />
          </div>
        </div>
        <label htmlFor="proposal-note">Note to the client (optional)</label>
        <textarea id="proposal-note" maxLength={800} rows={2} {...field("note")} />
        <fieldset className="agency-areas-reset">
          <legend className="agency-form-legend">Fixes in scope ({picked.size})</legend>
          <ul className="agency-pick">
            {plan.map((item) => (
              <li key={item.title}>
                <label>
                  <input checked={picked.has(item.title)} onChange={() => toggle(item.title)} type="checkbox" />
                  <span>
                    {item.title}
                    {item.scoreGain ? <span className="app-card-subtle"> +{item.scoreGain}</span> : null}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        <div className="agency-actions">
          <button className="app-button" disabled={create.isPending || !picked.size} type="submit">
            {create.isPending ? "Creating…" : "Create proposal"}
          </button>
        </div>
      </form>
      {create.error && <StatusMessage tone="error">{create.error.message}</StatusMessage>}
      {proposal && (
        <StatusMessage tone="success">
          Proposal ready.{" "}
          <a href={proposal.url} rel="noreferrer" target="_blank">
            Open it
          </a>{" "}
          <CopyButton className="text-button" label="Copy link" value={proposal.url} />
        </StatusMessage>
      )}
    </section>
  );
}

function PeerCard({ reportId }) {
  const query = useQuery({
    queryKey: ["report", reportId, "peer-benchmark"],
    queryFn: () => apiFetch(`/api/reports/${enc(reportId)}/peer-benchmark`)
  });
  const data = query.data;
  if (!data?.unlocked) return null;
  const peer = data.benchmark;
  const impl = data.implementation;
  const hasImpl = impl?.rate !== null && impl?.rate !== undefined;
  return (
    <section className="app-card" aria-labelledby="peer-title">
      <div className="app-card-head">
        <div>
          <h2 id="peer-title">How this site compares</h2>
          <p className="app-card-subtle">Also shown in the client report and PDF.</p>
        </div>
      </div>
      <div className="agency-peer">
        {peer ? (
          <>
            <p>
              <strong>Better than {peer.scorePercentile}%</strong> of {peer.sites} similar {peer.label}
            </p>
            <p className="app-card-subtle">
              Score {data.score} against a median of {peer.medianScore}.
              {peer.issuesPercentile === null ? "" : <> Fewer issues than {peer.issuesPercentile}% of them.</>}
            </p>
            <p className="agency-source">
              Source: anonymised SEO Fix Kit audits, last {peer.windowDays} days, as of {peer.day}
            </p>
          </>
        ) : (
          <p className="app-card-subtle">Not enough similar sites yet. A comparison shows once 20 have been audited.</p>
        )}
        {hasImpl && (
          <p>
            <strong>{impl.rate}%</strong> of recommended fixes shipped ({impl.shipped} of {impl.recommended}, across{" "}
            {impl.audits} audits)
          </p>
        )}
      </div>
    </section>
  );
}
