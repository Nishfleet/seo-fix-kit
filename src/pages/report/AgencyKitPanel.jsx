import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { safeHostnameLabel } from "../../lib/format.js";
import { shortDate } from "../../lib/look-date.js";
import { PROPOSAL_CURRENCIES } from "../../../shared/agency-constants.js";
import { proposalDefaultPicks, proposalPlan, proposalScore } from "../../../shared/proposal-scope.js";
import { dayOf, defaultNextStepOn } from "../../../shared/proposal-follow-up.js";
import { useNewLook } from "../../lib/new-look.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { queryKeys } from "../../lib/queries.js";
import { fetchClientTools } from "./client-tools.js";
import "../beta/agency.css";
import "./agency-kit-new.css";
import Sentence from "../../components/Sentence.jsx";
import { Link } from "../../lib/router.jsx";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { focusRevealed } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const enc = encodeURIComponent;

export default function AgencyKitPanel({ report }) {
  const newLook = useNewLook();
  if (newLook) {
    return (
      <div className="akit-nl akit-nl-stack">
        {report.auditTemplate?.label && (
          <p className="akit-nl-scope">{`Scope: ${report.auditTemplate.label}. ${report.auditTemplate.focusFindings} of the problems are in its focus areas (${report.auditTemplate.focusAreas.join(", ")}).`}</p>
        )}
        <PeerCard nl reportId={report.id} />
        <SummaryCard nl reportId={report.id} />
        <ProposalCard nl report={report} />
      </div>
    );
  }
  return (
    <>
      {report.auditTemplate?.label && (
        <p className="app-card-subtle">{`Scope: ${report.auditTemplate.label}. ${report.auditTemplate.focusFindings} of the problems are in its focus areas (${report.auditTemplate.focusAreas.join(", ")}).`}</p>
      )}
      <PeerCard reportId={report.id} />
      <SummaryCard reportId={report.id} />
      <ProposalCard report={report} />
    </>
  );
}

const lines = (value) =>
  value
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

function summaryDraft(data) {
  const summary = data?.summary;
  return {
    headline: summary?.headline || "",
    wins: (summary?.wins || []).join("\n"),
    problems: (summary?.problems || []).join("\n"),
    nextSteps: (summary?.nextSteps || []).join("\n"),
    note: data?.note || ""
  };
}

export function SummaryCard({ reportId, nl = false }) {
  const checks = useFieldErrors();
  const [language, setLanguage] = useState("en");
  const [draft, setDraft] = useState(/** @type {ReturnType<typeof summaryDraft> | null} */ (null));
  const [confirming, setConfirming] = useState(false);
  const editButton = useFocusWhenGone(Boolean(draft));
  const emailButton = useFocusWhenGone(confirming);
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
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      setDraft(null);
    }
  });
  const save = useMutation({
    mutationFn: (
      /** @type {{ published: boolean, send?: boolean, edits?: ReturnType<typeof summaryDraft> | null }} */ input
    ) =>
      apiFetch(`/api/reports/${enc(reportId)}/client-summary`, {
        method: "PUT",
        body: {
          language,
          published: input.published,
          send: Boolean(input.send),
          ...(input.edits
            ? {
                headline: input.edits.headline,
                wins: lines(input.edits.wins),
                problems: lines(input.edits.problems),
                nextSteps: lines(input.edits.nextSteps),
                note: input.edits.note
              }
            : {})
        },
        fallbackError: "The summary didn’t save. Try again."
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(key, data);
      setDraft(null);
    }
  });
  const sendNow = useMutation({
    mutationFn: () =>
      apiFetch(`/api/reports/${enc(reportId)}/send-to-clients`, {
        method: "POST",
        body: {},
        fallbackError: "The report email didn’t send. Try again."
      }),
    onSuccess: () => {
      setConfirming(false);
      queryClient.invalidateQueries({ queryKey: key });
    }
  });
  const data = query.data;
  if (!data?.unlocked) return null;
  const summary = data.summary;
  const busy = write.isPending || save.isPending || sendNow.isPending;
  const recipients = data.clientEmail?.recipients || [];
  const held = Boolean(data.clientEmail?.held);
  const sent = save.data?.sent || sendNow.data?.sent;
  const sentNote = sent && (
    <StatusMessage tone={sent.count ? "success" : "error"}>
      {sent.count
        ? `Sent to ${sent.count} client ${sent.count === 1 ? "address" : "addresses"}${sent.summaryIncluded ? " with the summary" : ""}.`
        : "The report email didn’t reach anyone. Check the client addresses."}
    </StatusMessage>
  );
  const field = (name) => ({
    value: draft?.[name] ?? "",
    onChange: (event) => setDraft((current) => ({ ...current, [name]: event.target.value }))
  });
  const addWork = (text) =>
    setDraft((current) => ({ ...current, wins: [current.wins.trim(), text].filter(Boolean).join("\n") }));
  const failure = (mutation) => mutation.error && <StatusMessage tone="error">{mutation.error.message}</StatusMessage>;
  const secondary = nl ? "akit-nl-link" : "app-button-secondary";
  const main = nl ? "app-button-secondary" : "app-button";
  return (
    <section className={nl ? "akit-nl-section" : "app-card"} aria-labelledby="client-summary-title" id="client-summary">
      <div className="app-card-head">
        <div>
          <h2 id="client-summary-title">Client summary</h2>
          <p className="app-card-subtle">
            Wins, problems and next steps in plain words, in your client’s language. Edit it, then publish it to show it
            at the top of the client link, the PDF, the report email and their portal.
          </p>
        </div>
        {summary && (
          <span className={`app-badge ${data.published ? "good" : "neutral"}`}>
            {data.published ? "Published" : "Draft"}
          </span>
        )}
      </div>
      <div className="agency-row">
        <select
          aria-label="Summary language"
          onChange={(event) => {
            setLanguage(event.target.value);
            setDraft(null);
          }}
          value={language}
        >
          {Object.entries(data.languages).map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>
        {!draft && (
          <BusyButton
            className={summary ? secondary : main}
            disabled={busy || !data.enabled}
            onClick={() => write.mutate()}
            type="button"
          >
            {write.isPending ? "Writing…" : summary ? "Write it again" : "Write summary"}
          </BusyButton>
        )}
      </div>
      {!data.enabled && <StatusMessage tone="info">Summaries aren’t switched on yet.</StatusMessage>}
      {failure(write)}
      {held && !sent && (
        <StatusMessage tone="info">
          {summary
            ? `The report email to ${recipients.join(", ")} is on hold until you approve this summary.`
            : `The report email to ${recipients.join(", ")} is on hold until you approve it. Write a summary, or send it as it is.`}
        </StatusMessage>
      )}
      {held && !sent && !summary && !draft && (
        <div className="agency-actions">
          <BusyButton className={secondary} disabled={busy} onClick={() => sendNow.mutate()} type="button">
            {sendNow.isPending ? "Sending…" : "Send without a summary"}
          </BusyButton>
        </div>
      )}
      {!summary && !draft && (
        <>
          {failure(sendNow)}
          {sentNote}
        </>
      )}
      {summary && !draft && (
        <>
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
            {data.note && <p className="agency-summary-note">{data.note}</p>}
          </div>
          <div className="agency-actions">
            {held && (
              <BusyButton
                className={main}
                disabled={busy}
                onClick={() => save.mutate({ published: true, send: true })}
                type="button"
              >
                {save.isPending ? "Sending…" : "Approve and send"}
              </BusyButton>
            )}
            <BusyButton
              className={held ? secondary : main}
              disabled={busy}
              onClick={() => save.mutate({ published: !data.published })}
              type="button"
            >
              {save.isPending && !held ? "Saving…" : data.published ? "Unpublish" : "Publish"}
            </BusyButton>
            <BusyButton
              className={secondary}
              disabled={busy}
              onClick={() => setDraft(summaryDraft(data))}
              ref={editButton}
              type="button"
            >
              Edit
            </BusyButton>
            {!held && recipients.length > 0 && !confirming && (
              <BusyButton
                className="text-button"
                disabled={busy}
                onClick={() => setConfirming(true)}
                ref={emailButton}
                type="button"
              >
                Email it to the client
              </BusyButton>
            )}
            {confirming && (
              <span className="confirm-inline">
                <BusyButton
                  className="text-button accent-text"
                  disabled={busy}
                  onClick={() => sendNow.mutate()}
                  ref={focusRevealed}
                  type="button"
                >
                  {sendNow.isPending ? "Sending…" : `Send to ${recipients.join(", ")}`}
                </BusyButton>
                <button className="text-button" onClick={() => setConfirming(false)} type="button">
                  Cancel
                </button>
              </span>
            )}
          </div>
          {failure(save)}
          {failure(sendNow)}
          {sentNote}
        </>
      )}
      {draft && (
        <form
          {...checks.formProps}
          className="agency-form"
          onSubmit={checks.guard((event) => {
            event.preventDefault();
            save.mutate({ published: data.published, edits: draft });
          })}
        >
          <label htmlFor="summary-headline">Headline</label>
          <input
            {...checks.fieldProps("summary-headline", "Headline")}
            maxLength={300}
            ref={focusRevealed}
            required
            {...field("headline")}
            {...busyControl(busy)}
          />
          {checks.errorFor("summary-headline")}
          <div className="agency-fields">
            {[
              ["wins", summary?.labels.wins || "Wins"],
              ["problems", summary?.labels.problems || "Problems"],
              ["nextSteps", summary?.labels.nextSteps || "Next steps"]
            ].map(([name, label]) => (
              <div key={name}>
                <label htmlFor={`summary-${name}`}>{label}</label>
                <textarea id={`summary-${name}`} rows={4} {...field(name)} {...busyControl(busy)} />
              </div>
            ))}
          </div>
          <p className="field-note">One point per line, up to 6 in each list.</p>
          {data.recentWork?.length > 0 && (
            <fieldset className="agency-areas-reset">
              <legend className="agency-form-legend">Add what you did lately</legend>
              <div className="agency-work-picks">
                {data.recentWork.map((item) => (
                  <BusyButton
                    className={secondary}
                    disabled={busy || draft.wins.includes(item.text)}
                    key={`${item.kind}-${item.createdAt}-${item.text}`}
                    onClick={() => addWork(item.text)}
                    type="button"
                  >
                    {item.text}
                  </BusyButton>
                ))}
              </div>
            </fieldset>
          )}
          <label htmlFor="summary-note">Personal note (optional)</label>
          <textarea id="summary-note" maxLength={2000} rows={3} {...field("note")} {...busyControl(busy)} />
          <div className="agency-actions">
            <BusyButton className={main} disabled={busy} type="submit">
              {save.isPending ? "Saving…" : data.published ? "Save and keep published" : "Save draft"}
            </BusyButton>
            {!data.published && (
              <BusyButton
                className={secondary}
                disabled={busy}
                onClick={() => save.mutate({ published: true, send: held, edits: draft })}
                type="button"
              >
                {held ? "Save, approve and send" : "Save and publish"}
              </BusyButton>
            )}
            <BusyButton className="text-button" disabled={busy} onClick={() => setDraft(null)} type="button">
              Cancel
            </BusyButton>
          </div>
          {failure(save)}
        </form>
      )}
    </section>
  );
}

export function ProposalCard({ report, nl = false }) {
  const checks = useFieldErrors();
  const plan = proposalPlan(report);
  const [picked, setPicked] = useState(() => new Set(proposalDefaultPicks(plan)));
  const [form, setForm] = useState({
    title: "SEO repair plan",
    clientName: safeHostnameLabel(report.url),
    price: "",
    currency: "USD",
    billing: "once",
    bookingUrl: "",
    note: "",
    nextStep: "",
    nextStepOn: defaultNextStepOn()
  });
  const [today] = useState(() => dayOf(Date.now()));
  const create = useMutation({
    mutationFn: () =>
      apiFetch(`/api/reports/${enc(report.id)}/proposals`, {
        method: "POST",
        body: { ...form, price: Number(form.price), items: [...picked] },
        fallbackError: "The proposal wasn’t created. Try again."
      })
  });
  const tools = useQuery({
    queryKey: queryKeys.clientTools(report.id),
    queryFn: () => fetchClientTools(report.id),
    enabled: Boolean(report.id)
  });
  if (!plan.length) return null;
  const agency = tools.isError ? true : tools.data?.agencyActive;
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
  const proposalForm = (
    <form
      {...checks.formProps}
      className="agency-form"
      onSubmit={checks.guard((event) => {
        event.preventDefault();
        create.mutate();
      })}
    >
      <div className="agency-fields">
        <div className="akit-nl-wide">
          <label htmlFor="proposal-name">Title</label>
          <input {...checks.fieldProps("proposal-name", "Title")} maxLength={120} required {...field("title")} />
          {checks.errorFor("proposal-name")}
        </div>
        <div className="akit-nl-wide">
          <label htmlFor="proposal-client">Client</label>
          <input id="proposal-client" maxLength={120} {...field("clientName")} />
        </div>
        <div>
          <label htmlFor="proposal-price">Price</label>
          <input
            {...checks.fieldProps("proposal-price", "Price")}
            inputMode="decimal"
            min="1"
            required
            step="any"
            type="number"
            {...field("price")}
          />
          {checks.errorFor("proposal-price")}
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
        <div className="akit-nl-wide">
          <label htmlFor="proposal-booking">Booking link</label>
          <input
            {...checks.fieldProps("proposal-booking", "Booking link")}
            placeholder="https://cal.com/you"
            type="url"
            {...field("bookingUrl")}
          />
          {checks.errorFor("proposal-booking")}
        </div>
      </div>
      <div className="agency-fields">
        <div className="akit-nl-wide">
          <label htmlFor="proposal-next-step">Next step for the client</label>
          <input
            id="proposal-next-step"
            maxLength={160}
            placeholder={form.bookingUrl ? "Book a call to agree the work" : "Reply to say yes or ask questions"}
            {...field("nextStep")}
          />
        </div>
        <div>
          <label htmlFor="proposal-next-step-on">By</label>
          <input
            {...checks.fieldProps("proposal-next-step-on", "Date")}
            min={today}
            required
            type="date"
            {...field("nextStepOn")}
          />
          {checks.errorFor("proposal-next-step-on")}
        </div>
      </div>
      <p className="app-card-subtle">
        The client sees this on the proposal. If the date passes with no answer, we remind you here in the app. We never
        email your client.
      </p>
      <label htmlFor="proposal-note">Note to the client (optional)</label>
      <textarea id="proposal-note" maxLength={800} rows={2} {...field("note")} />
      <fieldset className="agency-areas-reset">
        <legend className="agency-form-legend">{`Fixes in scope (${picked.size})`}</legend>
        <ul className="agency-pick">
          {plan.map((item) => (
            <li key={item.title}>
              <label>
                <input checked={picked.has(item.title)} onChange={() => toggle(item.title)} type="checkbox" />
                {nl ? (
                  <>
                    <span className="akit-nl-pick-title">
                      {item.title}
                      {item.pages > 1 ? <span className="akit-nl-pick-pages"> {`· ${item.pages} pages`}</span> : null}
                    </span>
                    {item.scoreGain ? <span className="akit-nl-num">+{item.scoreGain}</span> : null}
                  </>
                ) : (
                  <span>
                    {item.title}
                    {item.pages > 1 ? <span className="app-card-subtle"> {`· ${item.pages} pages`}</span> : null}
                    {item.scoreGain ? <span className="app-card-subtle"> +{item.scoreGain}</span> : null}
                  </span>
                )}
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div className="agency-actions">
        <BusyButton className="app-button" disabled={create.isPending || !picked.size} type="submit">
          {create.isPending ? "Creating…" : "Create proposal"}
        </BusyButton>
      </div>
    </form>
  );
  return (
    <section className={nl ? "akit-nl-section" : "app-card"} aria-labelledby="proposal-title">
      <div className="app-card-head">
        <div>
          <h2 id="proposal-title">Make a proposal</h2>
          <p className="app-card-subtle">
            Turn these fixes into a priced plan your client can open, with the score they get after the work and a link
            to book a call. You get an email when they open it.
          </p>
        </div>
      </div>
      {agency === undefined ? null : !agency ? (
        <p className="app-card-subtle">
          Comes with Agency Workspace. <Link to="/beta/billing">Choose it under Billing</Link>
        </p>
      ) : nl ? (
        <div className="akit-nl-proposal">
          {proposalForm}
          <ProposalPreview form={form} picked={picked} plan={plan} report={report} />
        </div>
      ) : (
        proposalForm
      )}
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

const BILLING_LABELS = { once: "one-time", month: "per month" };

function money(amount, currency) {
  try {
    return new Intl.NumberFormat("en", {
      style: "currency",
      currency,
      maximumFractionDigits: amount % 1 ? 2 : 0
    }).format(amount);
  } catch {
    return `${currency} ${amount.toFixed(2)}`;
  }
}

function ProposalPreview({ form, picked, plan, report }) {
  const price = Number(form.price);
  const score = report.score;
  const now = Number(score);
  const hasScore = score !== null && score !== undefined && score !== "" && Number.isFinite(now);
  const base = Math.max(0, Math.min(100, now));
  const after = proposalScore(
    report,
    plan.filter((item) => picked.has(item.title))
  );
  return (
    <aside aria-labelledby="proposal-preview-title" className="akit-nl-preview">
      <h3 id="proposal-preview-title">What your client sees</h3>
      <p className="akit-nl-preview-name">{form.title.trim() || "SEO repair plan"}</p>
      {form.clientName.trim() && <p className="akit-nl-preview-client">For {form.clientName.trim()}</p>}
      <dl>
        <div>
          <dt>Price</dt>
          <dd>
            {price > 0 ? (
              <>
                {money(price, form.currency)}{" "}
                <span className="akit-nl-preview-unit">{BILLING_LABELS[form.billing]}</span>
              </>
            ) : (
              <span className="akit-nl-preview-unit">Not set</span>
            )}
          </dd>
        </div>
        <div>
          <dt>Fixes</dt>
          <dd>{picked.size}</dd>
        </div>
        <div>
          <dt>Next step</dt>
          <dd>
            {form.nextStep.trim() ||
              (form.bookingUrl ? "Book a call to agree the work" : "Reply to say yes or ask questions")}
            {form.nextStepOn && <span className="akit-nl-preview-unit">{` by ${shortDate(form.nextStepOn)}`}</span>}
          </dd>
        </div>
        {hasScore && (
          <div>
            <dt>Score</dt>
            <dd>
              {base}
              <span className="sr-only"> now,</span> <span aria-hidden="true">→</span> {after}
              <span className="sr-only"> after the work</span>
            </dd>
          </div>
        )}
      </dl>
    </aside>
  );
}

function comparisonDay(day) {
  const value = String(day || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const sameYear = value.slice(0, 4) === String(new Date().getFullYear());
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC"
  }).format(new Date(value));
}

export function PeerCard({ reportId, nl = false }) {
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
    <section className={nl ? "akit-nl-section" : "app-card"} aria-labelledby="peer-title">
      <div className="app-card-head">
        <div>
          <h2 id="peer-title">How this site compares</h2>
          <p className="app-card-subtle">Also shown in the client report and PDF.</p>
        </div>
      </div>
      <div className="agency-peer">
        {peer ? (
          <>
            <Sentence
              as="p"
              text="{0} of {1} similar {2}"
              values={[<strong key="s">{`Better than ${peer.scorePercentile}%`}</strong>, peer.sites, peer.label]}
            />
            <p className="app-card-subtle">
              {`Score ${data.score} against a median of ${peer.medianScore}.`}
              {peer.issuesPercentile === null ? "" : <> {`Fewer issues than ${peer.issuesPercentile}% of them.`}</>}
            </p>
            <p className="agency-source">
              {`Source: anonymised SEO Fix Kit audits, last ${peer.windowDays} ${forCount(peer.windowDays, "day", "days")}, as of ${nl ? comparisonDay(peer.day) : peer.day}`}
            </p>
          </>
        ) : (
          <p className="app-card-subtle">Not enough similar sites yet. A comparison shows once 20 have been audited.</p>
        )}
        {hasImpl && (
          <Sentence
            as="p"
            text="{0} of recommended fixes shipped ({1} of {2}, across {3} audits)"
            values={[<strong key="s">{`${impl.rate}%`}</strong>, impl.shipped, impl.recommended, impl.audits]}
          />
        )}
      </div>
    </section>
  );
}
