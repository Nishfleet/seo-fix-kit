import "./billing-extras.css";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { Badge, PanelLoadError } from "../../components/AppStates.jsx";
import { DataAllowanceBar } from "../../components/DataAllowanceMeter.jsx";
import { SettingsHint } from "./SettingsHint.jsx";
import { spendLinesShown } from "../../../shared/pricing-flags.js";
import { newLookOn } from "../../lib/new-look.js";

const extrasKey = ["billing-extras"];

const fetchExtras = () => apiFetch("/api/billing/extras", { fallbackError: "Usage didn’t load." });

async function openAddonCheckout(addon) {
  const payload = await apiFetch("/api/billing/addon-checkout", {
    method: "POST",
    body: { addon },
    fallbackError: "Checkout didn’t open. Try again."
  });
  if (payload.checkoutUrl) window.location.href = payload.checkoutUrl;
  return payload;
}

const sendNonprofitRequest = (body) =>
  apiFetch("/api/billing/nonprofit-request", {
    method: "POST",
    body,
    fallbackError: "Your request wasn’t sent. Try again."
  });

const dollars = (value) =>
  `$${Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: Number(value) % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** @returns {boolean} true when the new look should say nothing has been spent instead of drawing an empty meter */
const nothingSpent = (allowance) =>
  newLookOn() && !(Number(allowance.spentUsd) > 0) && !allowance.pausedUntil && allowance.level !== "full";

function SpendLines({ lines: allLines, spentUsd }) {
  const lines = spendLinesShown(allLines, spentUsd);
  if (!lines.length) return null;
  return (
    <ul aria-label="What used paid data this month" className="billing-spend-lines">
      {lines.map((line) => (
        <li key={line.feature}>
          <span>{line.feature}</span>
          <span>${line.usd.toFixed(2)}</span>
        </li>
      ))}
    </ul>
  );
}

function AddonButtons({ addons, shopifyBilled = false }) {
  const checkout = useMutation({ mutationFn: openAddonCheckout });
  if (!addons.length) return null;
  return (
    <div className="billing-addons">
      {addons.map((addon) => (
        <div className="billing-addon" key={addon.key}>
          <div>
            <strong>{addon.name}</strong>
            <p>{addon.detail}</p>
          </div>
          <button
            className="app-button-secondary"
            disabled={checkout.isPending || checkout.isSuccess}
            onClick={() => checkout.mutate(addon.key)}
            type="button"
          >
            {checkout.isPending && checkout.variables === addon.key ? "Opening…" : "Buy"}
          </button>
        </div>
      ))}
      {checkout.isError && <StatusMessage tone="error">{checkout.error.message}</StatusMessage>}
      <p className="app-footnote">
        {shopifyBilled
          ? "One-time charge on your Shopify bill, not a subscription. You approve the price in Shopify first."
          : "One-time payment, not a subscription. You see the price before you pay."}
      </p>
    </div>
  );
}

const NONPROFIT_STATUS = {
  pending: ["info", "We’re reviewing your request and will email you within two working days."],
  approved: ["good", "Approved. Your discount is applied when you get Pro."],
  used: ["good", "Your discount was applied to Pro."],
  declined: ["neutral", "We couldn’t approve this one. Reply to our email if you have questions."]
};

function NonprofitCard({ status }) {
  const queryClient = useQueryClient();
  const [organisation, setOrganisation] = useState("");
  const [note, setNote] = useState("");
  const send = useMutation({
    mutationFn: sendNonprofitRequest,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: extrasKey })
  });
  const known = NONPROFIT_STATUS[status];
  return (
    <section className="app-card" aria-labelledby="nonprofit-title">
      <div className="app-card-head">
        <h2 id="nonprofit-title">Student and nonprofit discount</h2>
        {known && <Badge tone={known[0]}>{status[0].toUpperCase() + status.slice(1)}</Badge>}
      </div>
      {known ? (
        <p className="app-card-text">{known[1]}</p>
      ) : (
        <form
          className="billing-nonprofit-form"
          onSubmit={(event) => {
            event.preventDefault();
            send.mutate({ organisation, note });
          }}
        >
          <p className="app-card-text">
            Students, schools and nonprofits can get a discount on Pro. Signed in with an .edu, .ac or .org email? Just
            send this. Otherwise, tell us a little about your organisation.
          </p>
          <label htmlFor="nonprofit-organisation">Organisation</label>
          <input
            id="nonprofit-organisation"
            maxLength={160}
            onChange={(event) => setOrganisation(event.target.value)}
            value={organisation}
          />
          <label htmlFor="nonprofit-note">About your organisation</label>
          <textarea
            id="nonprofit-note"
            maxLength={1000}
            onChange={(event) => setNote(event.target.value)}
            rows={3}
            value={note}
          />
          <div>
            <button className="app-button-secondary" disabled={send.isPending} type="submit">
              {send.isPending ? "Sending…" : "Ask for the discount"}
            </button>
          </div>
          {send.isError && <StatusMessage tone="error">{send.error.message}</StatusMessage>}
        </form>
      )}
    </section>
  );
}

export default function BillingExtras({ checkoutReturn = "" }) {
  const query = useQuery({ queryKey: extrasKey, queryFn: fetchExtras, retry: false });
  const extras = query.data;
  if (query.isError) return <PanelLoadError className="app-card" query={query} title="Paid data and add-ons" />;
  if (!extras) return null;
  const allowance = extras.allowance || {};
  const credits = (extras.addons || []).filter((addon) => addon.kind === "data_credits" || addon.kind === "rank_daily");
  const agencyAddons = (extras.addons || []).filter((addon) => addon.kind === "agency_limit");
  return (
    <>
      {checkoutReturn === "addon-return" && (
        <StatusMessage tone="success">
          {extras.shopifyBilled
            ? "Thanks. Your purchase is added and shows on your next Shopify bill."
            : "Thanks. Your purchase shows here once Dodo confirms the payment."}
        </StatusMessage>
      )}
      {allowance.level && allowance.level !== "none" && (
        <section className="app-card" aria-labelledby="paid-data-title">
          <div className="app-card-head">
            <div className="settings-title-row">
              <h2 id="paid-data-title">Paid data</h2>
              <SettingsHint label="What paid data covers">
                Covers rank checks, AI Overviews, the Maps grid, search volumes, AI answers from ChatGPT, Gemini and
                Google AI Mode, keyword, traffic and backlink research, Amazon search positions, content scores, local
                citation checks, competitor ads and AI drafts. Resets on the 1st.
              </SettingsHint>
            </div>
          </div>
          {nothingSpent(allowance) ? (
            <p className="app-card-text billing-no-spend">
              {`No paid data used yet this month. Your limit is ${dollars(allowance.totalUsd)}, and it resets on the 1st.`}
            </p>
          ) : (
            <DataAllowanceBar allowance={allowance} />
          )}
          <SpendLines lines={allowance.byFeature} spentUsd={allowance.spentUsd} />
          <AddonButtons addons={credits} shopifyBilled={extras.shopifyBilled} />
        </section>
      )}
      {agencyAddons.length > 0 && (
        <section className="app-card" aria-labelledby="agency-addons-title">
          <div className="app-card-head">
            <h2 id="agency-addons-title">Agency add-ons</h2>
          </div>
          <AddonButtons addons={agencyAddons} shopifyBilled={extras.shopifyBilled} />
        </section>
      )}
      {extras.nonprofit?.available && <NonprofitCard status={extras.nonprofit.status} />}
    </>
  );
}
