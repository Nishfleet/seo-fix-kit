import { useQuery } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { Metric } from "../../components/Metric.jsx";
import { formatDay } from "../../lib/format.js";
import { fetchAdminRevenueMetrics } from "../../lib/requests.js";

const usd = (minor) => `$${Math.round(Number(minor || 0) / 100).toLocaleString("en-US")}`;
const pct = (value) => (value === null || value === undefined ? "–" : `${value}%`);
const share = (count, value) => (value === null || value === undefined ? "–" : `${count} (${value}%)`);
const usdCents = (minor) =>
  minor === null || minor === undefined ? "–" : `$${(Number(minor) / 100).toFixed(2).replace(/\.00$/, "")}`;
const FUNNEL_ORDER = [
  "signups",
  "trials",
  "trialPaid",
  "trialCancelled",
  "trialRefunded",
  "paid",
  "refunded",
  "net",
  "netPerSignup"
];
const PLAN_COLUMNS = [
  ["free", "Free"],
  ["proof_monitoring", "Pro"],
  ["agency_workspace", "Agency"]
];

function MrrChart({ months }) {
  if (months.length < 2) return null;
  const width = 320;
  const height = 72;
  const top = Math.max(1, ...months.map((row) => row.endMinor));
  const xy = months.map((row, index) => [
    4 + (index * (width - 8)) / (months.length - 1),
    height - 6 - ((height - 12) * row.endMinor) / top
  ]);
  const [lastX, lastY] = xy[xy.length - 1];
  return (
    <svg
      aria-label={`MRR from ${usd(months[0].endMinor)} in ${months[0].month} to ${usd(months[months.length - 1].endMinor)} in ${months[months.length - 1].month}`}
      height={height}
      role="img"
      style={{ maxWidth: "100%" }}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      <line stroke="var(--line)" x1="0" x2={width} y1={height - 6} y2={height - 6} />
      <polyline
        fill="none"
        points={xy.map(([x, y]) => `${x},${y}`).join(" ")}
        stroke="var(--accent)"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2"
      />
      {xy.map(([x, y], index) => (
        <circle cx={x} cy={y} fill="transparent" key={months[index].month} r="8">
          <title>{`${months[index].month}: ${usd(months[index].endMinor)} MRR`}</title>
        </circle>
      ))}
      <circle cx={lastX} cy={lastY} fill="var(--accent)" r="4" />
    </svg>
  );
}

function Table({ caption, head, children }) {
  return (
    <div className="search-performance-scroll">
      <table className="search-performance-table">
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {head.map((label) => (
              <th key={label} scope="col">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Section({ eyebrow, title, note = "", children }) {
  return (
    <div className="admin-panel">
      <div className="section-heading">
        <p className="beta-eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
      </div>
      {note && <p className="quiet-note">{note}</p>}
      {children}
    </div>
  );
}

function MrrSection({ mrr, pricing }) {
  const months = mrr.months || [];
  const latest = months[months.length - 1] || {};
  return (
    <Section
      eyebrow="MRR movements"
      title={`${usd(latest.endMinor)} MRR`}
      note={`Yearly plans count at a twelfth. ${pricing.priced} subscription changes priced from Dodo, ${pricing.estimated} from list price. 12-month GRR ${pct(mrr.trailing?.grrPct)}.`}
    >
      <section className="metric-strip admin-metrics" aria-label="This month">
        <Metric label="Accounts paying" value={latest.endAccounts || 0} />
        <Metric label="ARPA" value={usd(latest.arpaMinor)} />
        <Metric label="NRR this month" value={pct(latest.nrrPct)} />
        <Metric label="GRR this month" value={pct(latest.grrPct)} />
        <Metric label="NRR, 12 months" value={pct(mrr.trailing?.nrrPct)} />
      </section>
      <MrrChart months={months} />
      <Table
        caption="Monthly MRR movements"
        head={[
          "Month",
          "Start",
          "New",
          "Expansion",
          "Reactivation",
          "Contraction",
          "Churned",
          "End",
          "NRR",
          "GRR",
          "ARPA"
        ]}
      >
        {[...months].reverse().map((row) => (
          <tr key={row.month}>
            <th scope="row">{row.month}</th>
            <td>{usd(row.startMinor)}</td>
            <td>+{usd(row.newMinor)}</td>
            <td>+{usd(row.expansionMinor)}</td>
            <td>+{usd(row.reactivationMinor)}</td>
            <td>−{usd(row.contractionMinor)}</td>
            <td>−{usd(row.churnMinor)}</td>
            <td>{usd(row.endMinor)}</td>
            <td>{pct(row.nrrPct)}</td>
            <td>{pct(row.grrPct)}</td>
            <td>{usd(row.arpaMinor)}</td>
          </tr>
        ))}
      </Table>
    </Section>
  );
}

function CohortSection({ cohorts }) {
  const width = Math.max(1, ...cohorts.map((row) => row.cells.length));
  return (
    <Section
      eyebrow="Cohorts"
      title="Signups still paying and still auditing"
      note="Each cell: share of the signup month still paying at the end of month N, then the share that ran an audit that month."
    >
      <Table
        caption="Monthly signup cohorts"
        head={["Signed up", "People", ...Array.from({ length: width }, (_, n) => `M${n}`)]}
      >
        {[...cohorts].reverse().map((row) => (
          <tr key={row.cohort}>
            <th scope="row">{row.cohort}</th>
            <td>{row.size}</td>
            {Array.from({ length: width }, (_, n) => {
              const cell = row.cells[n];
              return (
                <td key={n} title={cell ? `${cell.paying} paying, ${cell.auditing} auditing` : ""}>
                  {cell && row.size ? `${pct(cell.payingPct)} · ${pct(cell.auditingPct)}` : ""}
                </td>
              );
            })}
          </tr>
        ))}
      </Table>
    </Section>
  );
}

function FunnelRow({ label, row }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td>{row.signups}</td>
      <td>{share(row.trials, row.trialPct)}</td>
      <td title={`${row.inTrial} still in trial`}>{share(row.trialPaid, row.trialPaidPct)}</td>
      <td>{share(row.trialCancelled, row.trialCancelledPct)}</td>
      <td>{share(row.trialRefunded, row.trialRefundedPct)}</td>
      <td title={`${row.fixPackPaid} bought a Fix Pack`}>{share(row.paid, row.paidPct)}</td>
      <td>{share(row.refunded, row.refundedPct)}</td>
      <td title={`${usd(row.grossMinor)} paid, ${usd(row.refundMinor)} refunded`}>{usd(row.netMinor)}</td>
      <td>{usdCents(row.netPerSignupMinor)}</td>
    </tr>
  );
}

function FunnelSection({ funnel }) {
  const weeks = funnel.weeks || [];
  const total = funnel.total || {};
  const otherCurrency = total.otherCurrencyPayments || 0;
  return (
    <Section
      eyebrow="Signup to paid"
      title={`${usdCents(total.netPerSignupMinor)} net revenue per signup, last ${weeks.length} weeks`}
      note={`Each row is the signups of one week, followed to today. ${total.inTrial || 0} trials are still running and are left out of the trial rates.${otherCurrency ? ` ${otherCurrency} payments in other currencies are counted as paid, not as revenue.` : ""}`}
    >
      <Table
        caption="Weekly signup cohorts: trial, paid, refunds and net revenue"
        head={[
          "Week of",
          "Signups",
          "Started trial",
          "Trial → paid",
          "Cancelled in trial",
          "Refunded after trial",
          "Paid",
          "Refunded payers",
          "Net revenue",
          "Net per signup"
        ]}
      >
        {[...weeks].reverse().map((row) => (
          <FunnelRow key={row.week} label={formatDay(row.week)} row={row} />
        ))}
        <FunnelRow label="All weeks" row={total} />
      </Table>
      <ul className="quiet-note">
        {FUNNEL_ORDER.filter((key) => funnel.definitions?.[key]).map((key) => (
          <li key={key}>{funnel.definitions[key]}</li>
        ))}
      </ul>
    </Section>
  );
}

function ExperimentTable({ experiment }) {
  return (
    <>
      <h3>
        {experiment.key}
        {experiment.enabled ? "" : " (off)"}
      </h3>
      {experiment.description && <p className="quiet-note">{experiment.description}</p>}
      <Table
        caption={`Paywall experiment ${experiment.key} by variant`}
        head={["Variant", "Exposed", "Signups", "Trials", "Paid", "Refunded payers", "Net revenue", "Net per signup"]}
      >
        {experiment.variants.map((row) => (
          <tr key={row.variant}>
            <th scope="row">{row.variant}</th>
            <td>{row.exposures}</td>
            <td>{row.signups}</td>
            <td>{row.trials}</td>
            <td>{row.paid}</td>
            <td>{row.refunded}</td>
            <td title={`${usd(row.grossMinor)} paid, ${usd(row.refundMinor)} refunded`}>{usd(row.netMinor)}</td>
            <td>{usdCents(row.netPerSignupMinor)}</td>
          </tr>
        ))}
      </Table>
      <p className="quiet-note">{experiment.verdict.note}</p>
    </>
  );
}

function ExperimentSection({ report }) {
  const list = report.experiments || [];
  return (
    <Section
      eyebrow="Paywall experiments"
      title={
        list.some((entry) => entry.enabled) ? "Variants judged on net revenue per signup" : "No experiment running"
      }
      note={`Signed-in accounts get one variant for good, from a hash of their email and the experiment name, recorded the first time they see the paywall. Visitors who are not signed in always see the default. Counts and money are from after each account's first exposure. Net per signup is net revenue divided by exposed accounts. A variant needs ${report.minPaidPerVariant} paid conversions before a difference means anything.`}
    >
      {list.map((experiment) => (
        <ExperimentTable experiment={experiment} key={experiment.key} />
      ))}
      {!list.length && (
        <p className="quiet-note">Turn one on in shared/paywall-experiments.js by setting enabled to true.</p>
      )}
    </Section>
  );
}

function AdoptionSection({ adoption }) {
  const last = adoption.weeks.length - 1;
  const paying = adoption.accounts[last] || {};
  const share = (count, plan) =>
    plan === "free" || !paying[plan] ? "" : ` (${Math.round((count / paying[plan]) * 100)}%)`;
  return (
    <Section
      eyebrow="Feature adoption"
      title={`Week of ${adoption.weeks[last] || ""}`}
      note={`Accounts that used each feature this week, by plan, with the 8-week trend in accounts. Paying now: ${paying.proof_monitoring || 0} Pro, ${paying.agency_workspace || 0} Agency.`}
    >
      <Table
        caption="Weekly feature adoption by plan"
        head={["Feature", ...PLAN_COLUMNS.map(([, label]) => label), "8 weeks"]}
      >
        {adoption.features.map((feature) => {
          const week = feature.weekly[last] || {};
          const totals = feature.weekly.map((entry) => Object.values(entry).reduce((sum, value) => sum + value, 0));
          return (
            <tr key={feature.key}>
              <th scope="row">{feature.label}</th>
              {PLAN_COLUMNS.map(([plan]) => (
                <td key={plan}>
                  {week[plan] || 0}
                  {share(week[plan] || 0, plan)}
                </td>
              ))}
              <td title={adoption.weeks.map((day, index) => `${day}: ${totals[index]}`).join("\n")}>
                {totals.join(" · ")}
              </td>
            </tr>
          );
        })}
      </Table>
    </Section>
  );
}

function ChannelSection({ channels }) {
  return (
    <Section
      eyebrow="LTV by channel"
      title="Lifetime revenue by first touch"
      note="First touch is the utm_source or referrer from the earliest sign-up. Revenue is every kept USD payment over the customer's lifetime: Fix Packs plus each subscription charge, before tax. Plans with no payment on record are estimated from MRR."
    >
      <Table
        caption="Lifetime value by first-touch channel"
        head={["Channel", "Sign-ins", "Paying", "Fix Packs", "Subscriptions", "LTV"]}
      >
        {channels.map((row) => (
          <tr key={row.channel}>
            <th scope="row">{row.channel}</th>
            <td>{row.signIns}</td>
            <td>{row.payers}</td>
            <td>{usd(row.fixPackMinor)}</td>
            <td>{usd(row.subscriptionMinor)}</td>
            <td>{usd(row.ltvMinor)}</td>
          </tr>
        ))}
      </Table>
      {!channels.length && <p className="quiet-note">No sign-ins yet.</p>}
    </Section>
  );
}

const PLAN_NAMES = { free: "Free", proof_monitoring: "Pro", agency_workspace: "Agency" };

function HeardAboutSection({ heard }) {
  if (!heard) return null;
  return (
    <Section
      eyebrow="How did you hear about us?"
      title="What new accounts say brought them"
      note="One optional question after sign-up and before checkout. Plan is each account's plan today; paying means it pays now. Link tags are the utm_source and utm_campaign each account first arrived with."
    >
      <Table
        caption="Self-reported source by plan"
        head={[
          "Answer",
          "Accounts",
          "Share",
          ...heard.plans.map((plan) => PLAN_NAMES[plan] || plan),
          "Paying",
          "Said",
          "Link tags"
        ]}
      >
        {heard.rows.map((row) => (
          <tr key={row.key}>
            <th scope="row">{row.label}</th>
            <td>{row.total}</td>
            <td>{pct(row.sharePct)}</td>
            {heard.plans.map((plan) => (
              <td key={plan}>{row.plans[plan] || 0}</td>
            ))}
            <td>{row.paying}</td>
            <td>{row.others.join(", ") || "–"}</td>
            <td>{row.tags?.length ? row.tags.map(({ tag, count }) => `${tag} (${count})`).join(", ") : "–"}</td>
          </tr>
        ))}
      </Table>
      <p className="quiet-note">
        {heard.answered} answered, {heard.skipped} skipped.
      </p>
    </Section>
  );
}

function OutcomeRows({ rows }) {
  return rows.map((row) => (
    <tr key={row.key}>
      <th scope="row">{row.key}</th>
      <td>{row.total}</td>
      <td>{row.saved}</td>
      <td>{row.churned}</td>
      <td>{row.reactivated}</td>
      <td>{pct(row.saveRatePct)}</td>
      <td>{pct(row.reactivationPct)}</td>
    </tr>
  ));
}

function SaveSection({ outcomes }) {
  const head = ["Cancellations", "Saved", "Churned", "Reactivated", "Save rate", "Came back"];
  return (
    <Section
      eyebrow="Cancel outcomes"
      title="What happened after people cancelled"
      note="Last 12 months. Saved means still paying right after the cancel (another plan, or an accepted save offer). Reactivated means they paid again later."
    >
      <Table caption="Cancel outcomes by reason" head={["Reason", ...head]}>
        <OutcomeRows rows={outcomes.byReason} />
      </Table>
      <Table caption="Cancel outcomes by save offer" head={["Save offer", ...head]}>
        <OutcomeRows rows={outcomes.byOffer} />
      </Table>
      {!outcomes.byReason.length && <p className="quiet-note">No cancellations yet.</p>}
    </Section>
  );
}

const CATEGORY_LABELS = {
  value: "Value",
  price: "Price",
  risk: "Risk",
  effort: "Effort",
  unclassified: "Unclassified"
};

function CategoryTable({ caption, breakdown }) {
  return (
    <Table caption={caption} head={["Category", "Cancels", "Share", "Top reasons", "Saved", "Save rate"]}>
      {breakdown.categories.map((row) => (
        <tr key={row.key}>
          <th scope="row">{CATEGORY_LABELS[row.key] || row.key}</th>
          <td>{row.cancels}</td>
          <td>{pct(row.sharePct)}</td>
          <td>{row.topReasons.map((entry) => `${entry.reason || "no answer"} (${entry.count})`).join(", ") || "–"}</td>
          <td>{row.saved}</td>
          <td>{pct(row.saveRatePct)}</td>
        </tr>
      ))}
    </Table>
  );
}

function CancelCategorySection({ categories }) {
  if (!categories) return null;
  return (
    <Section
      eyebrow="Cancel reasons"
      title="Why people cancel: value, price, risk or effort"
      note="Each reason maps to one category; a free-text answer is sorted by keywords, and stays unclassified when it is unclear. Save rate is saves out of everyone who gave a reason in the app, saved or cancelled."
    >
      <CategoryTable breakdown={categories.d30} caption="Cancel reasons by category, last 30 days" />
      <p className="quiet-note">Last 30 days: {categories.d30.total} cancels. Last 90 days below.</p>
      <CategoryTable breakdown={categories.d90} caption="Cancel reasons by category, last 90 days" />
      <p className="quiet-note">Last 90 days: {categories.d90.total} cancels.</p>
    </Section>
  );
}

function RateSection({ rates }) {
  const row = (label, entry) => (
    <tr key={label}>
      <th scope="row">{label}</th>
      <td>{entry.paid}</td>
      <td>{entry.refunded}</td>
      <td>{pct(entry.refundPct)}</td>
      <td>{entry.disputed}</td>
      <td>{pct(entry.disputePct)}</td>
    </tr>
  );
  return (
    <Section eyebrow="Refunds and disputes" title="Last 30 days">
      <Table
        caption="Refund and dispute rate, 30 days"
        head={["Payments", "Paid", "Refunded", "Refund rate", "Disputed", "Dispute rate"]}
      >
        {row("Fix Packs", rates.fixPacks)}
        {row("All Dodo payments", rates.allPayments)}
      </Table>
    </Section>
  );
}

export function RevenueProductPanel() {
  const query = useQuery({ queryKey: ["admin-revenue-metrics"], queryFn: fetchAdminRevenueMetrics, staleTime: 60_000 });
  if (query.isPending) return <p className="quiet-note">Loading revenue and product metrics…</p>;
  if (query.isError) return <StatusMessage tone="error">{query.error.message}</StatusMessage>;
  const data = query.data;
  return (
    <section
      className="admin-grid"
      style={{ gridTemplateColumns: "minmax(0, 1fr)" }}
      aria-label="Revenue and product metrics"
    >
      <MrrSection mrr={data.mrr} pricing={data.pricing} />
      <RateSection rates={data.rates} />
      {data.funnel && <FunnelSection funnel={data.funnel} />}
      {data.experiments && <ExperimentSection report={data.experiments} />}
      <CohortSection cohorts={data.cohorts} />
      <AdoptionSection adoption={data.adoption} />
      <ChannelSection channels={data.channels} />
      <HeardAboutSection heard={data.heardAbout} />
      <SaveSection outcomes={data.saveOutcomes} />
      <CancelCategorySection categories={data.cancelCategories} />
    </section>
  );
}
