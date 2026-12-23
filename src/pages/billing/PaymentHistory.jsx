import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "../../api.js";
import { Badge, EmptyState } from "../../components/AppStates.jsx";
import { DownloadLink } from "../../components/DownloadLink.jsx";
import { HelpLink } from "../../components/HelpLink.jsx";
import { formatDay } from "../../lib/format.js";
import { shortDate } from "../../lib/look-date.js";
import { Link } from "../../lib/router.jsx";

const PAYMENT_TONES = {
  payment: "good",
  refund: "neutral",
  dispute: "bad",
  failed_payment: "bad",
  subscription: "good"
};

const NEW_LOOK_PAYMENT_KINDS = {
  payment: "Fix pack",
  refund: "Fix pack refund",
  dispute: "Fix pack dispute",
  failed_payment: "Fix pack, payment failed"
};

/** @param {string | number | null | undefined} label */
export const wholeDollars = (label) => String(label ?? "").replace(/(\$[\d,]+)\.00(?!\d)/g, "$1");

const REFUND_LABELS = { refunded: "Refunded", partially_refunded: "Partly refunded" };

function paymentTypeLabel(type = "") {
  if (type === "subscription") return "Plan";
  const text = String(type).replaceAll("_", " ");
  return text ? text[0].toUpperCase() + text.slice(1) : "Payment";
}

async function fetchSubscriptionPayments() {
  const { ok, payload } = await apiRequest("/api/billing/subscription-payments", { credentials: "include" });
  if (!ok || !payload?.ok) return { payments: [], unavailable: true };
  return { payments: payload.payments || [], unavailable: Boolean(payload.unavailable) };
}

function fixPackRow(payment, newLook) {
  const date = payment.disputedAt || payment.refundedAt || payment.paidAt || "";
  const description = newLook
    ? [NEW_LOOK_PAYMENT_KINDS[payment.type] || "Fix pack", payment.targetHost].filter(Boolean).join(", ")
    : [payment.targetHost, payment.displayReference].filter(Boolean).join(" · ");
  return {
    key: `${payment.id}-${payment.type}`,
    date,
    description: description || payment.statusLabel || "Payment",
    link: payment.reportPath || "",
    amount: payment.displayRefundAmount ? `−${payment.displayRefundAmount}` : payment.displayAmount || "",
    type: payment.type,
    receipt: ""
  };
}

function planRow(payment) {
  return {
    key: `plan-${payment.id}`,
    date: payment.paidAt,
    description: payment.name,
    link: "",
    amount: payment.amount,
    type: "subscription",
    typeLabel: REFUND_LABELS[payment.refund] || "",
    receipt: payment.receiptPath || "",
    receiptName: `receipt-${payment.id}.pdf`
  };
}

/** @param {{ payments: any[], newLook: boolean }} props */
export function PaymentHistory({ payments, newLook }) {
  const planQuery = useQuery({
    queryKey: ["billing", "subscription-payments"],
    queryFn: fetchSubscriptionPayments,
    staleTime: 5 * 60_000
  });
  const plan = planQuery.data;
  const rows = [
    ...payments.map((payment) => fixPackRow(payment, newLook)),
    ...(plan?.payments || []).map(planRow)
  ].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const day = (date) => (date ? (newLook ? shortDate(date) : formatDay(date)) : "–");

  return (
    <section className="app-card" aria-labelledby="payments-title">
      <div className="app-card-head">
        <h2 id="payments-title">
          Payment history <HelpLink article="billing" label="Billing" />
        </h2>
      </div>
      {plan?.unavailable && (
        <p className="app-card-text payment-history-note" role="status">
          Plan payments didn&rsquo;t load from Dodo Payments just now. Fix Pack payments are below. Try again in a
          minute.
        </p>
      )}
      {rows.length ? (
        <div className="app-table" role="table" aria-label="Payments">
          <div className="app-table-row app-table-headrow app-table-row-payments" role="row">
            <span role="columnheader">Date</span>
            <span role="columnheader">Description</span>
            <span role="columnheader">Amount</span>
            <span role="columnheader">Type</span>
          </div>
          {rows.map((row) => (
            <div className="app-table-row app-table-row-payments" role="row" key={row.key}>
              <span role="cell" className="app-table-muted">
                {day(row.date)}
              </span>
              <span role="cell" className="app-table-primary">
                {row.link ? <Link to={row.link}>{row.description}</Link> : row.description}
                {row.receipt && (
                  <>
                    {" "}
                    <DownloadLink
                      className="payment-receipt"
                      filename={row.receiptName}
                      href={row.receipt}
                      label={`Receipt, ${row.description}, ${day(row.date)}`}
                    >
                      Receipt
                    </DownloadLink>
                  </>
                )}
              </span>
              <span role="cell">{(newLook ? wholeDollars(row.amount) : row.amount) || "–"}</span>
              <span role="cell">
                <Badge tone={PAYMENT_TONES[row.type] || "neutral"}>{row.typeLabel || paymentTypeLabel(row.type)}</Badge>
              </span>
            </div>
          ))}
        </div>
      ) : planQuery.isPending ? null : (
        <EmptyState icon="receipt">No payments yet.</EmptyState>
      )}
    </section>
  );
}
