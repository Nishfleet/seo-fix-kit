import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { reviewPolicyProblems, reviewRequestTemplates } from "../../../shared/review-requests.js";
import { copyText } from "../../lib/browser.js";
import { fetchReviewRequests } from "../../lib/requests.js";
import { HelpLink } from "../../components/HelpLink.jsx";

const ReviewRequestSender = lazy(() => import("./ReviewRequestSender.jsx"));

const MARGIN = 2;

function qrMatrix(link) {
  const code = qrcode(0, "M");
  code.addData(link);
  code.make();
  const count = code.getModuleCount();
  let path = "";
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (code.isDark(row, col)) path += `M${col + MARGIN} ${row + MARGIN}h1v1h-1z`;
    }
  }
  return { size: count + MARGIN * 2, path };
}

function svgMarkup({ size, path }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

function downloadCard(svg, card, name) {
  const businessName = escapeHtml(name);
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${businessName}</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;margin:0}main{text-align:center;max-width:360px}svg{width:260px;height:260px}h1{font-size:22px}</style></head><body><main><h1>${businessName}</h1>${svg}<p>${escapeHtml(card)}</p></main></body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "review-card.html";
  anchor.click();
  URL.revokeObjectURL(url);
}

function Template({ id, label, value, onChange, rows }) {
  const problems = reviewPolicyProblems(value);
  const [copied, setCopied] = useState(false);
  return (
    <div className="review-template">
      <label htmlFor={id}>{label}</label>
      <textarea id={id} onChange={(event) => onChange(event.target.value)} rows={rows} value={value} />
      {problems.map((problem) => (
        <p className="review-policy-warning" key={problem.id} role="alert">
          {problem.message}
        </p>
      ))}
      <button className="app-button-secondary" onClick={async () => setCopied(await copyText(value))} type="button">
        {copied ? "Copied" : <>Copy {label.toLowerCase()}</>}
      </button>
    </div>
  );
}

function DestinationPicker({ destinations, value, onChange }) {
  if (destinations.length < 2) return null;
  return (
    <div className="team-sites-toggle" role="radiogroup" aria-label="Ask for a review on">
      {destinations.map((row) => (
        <button
          aria-checked={value === row.id}
          className={value === row.id ? "active" : ""}
          key={row.id}
          onClick={() => onChange(row.id)}
          role="radio"
          type="button"
        >
          {row.label}
        </button>
      ))}
    </div>
  );
}

export default function ReviewRequestPanel({ kit, reportId = "" }) {
  const [state, setState] = useState({ status: reportId ? "loading" : "ready", data: null });
  const [destination, setDestination] = useState(kit?.defaultDestination || (kit?.link ? "google" : ""));

  useEffect(() => {
    if (!reportId) return undefined;
    let live = true;
    fetchReviewRequests(reportId).then(
      (payload) =>
        live && setState({ status: payload.locked ? "locked" : "ready", data: payload.locked ? null : payload }),
      () => live && setState({ status: "locked", data: null })
    );
    return () => {
      live = false;
    };
  }, [reportId]);

  const kitLink = kit?.link || "";
  const destinations = useMemo(
    () =>
      state.data?.destinations?.length
        ? state.data.destinations
        : kit?.destinations?.length
          ? kit.destinations
          : kitLink
            ? [{ id: "google", label: "Google", link: kitLink }]
            : [],
    [state.data, kit, kitLink]
  );
  const chosen = destinations.find((row) => row.id === destination) || destinations[0] || null;
  const multiLocation = destinations.filter((row) => row.location || String(row.id).startsWith("google:")).length > 1;
  const reason = state.data?.reason || kit?.reason || "";
  const name = chosen?.location ? chosen.label : kit?.businessName || "your business";
  const link = chosen?.link || "";
  const site = chosen?.site || chosen?.label || "";
  const templates = useMemo(() => (link ? reviewRequestTemplates(name, link, site) : null), [name, link, site]);
  const qr = useMemo(() => (link ? qrMatrix(link) : null), [link]);
  const [edits, setEdits] = useState({});
  const [linkCopied, setLinkCopied] = useState(false);
  const email = edits[link]?.email ?? templates?.emailBody ?? "";
  const sms = edits[link]?.sms ?? templates?.sms ?? "";
  const edit = (key) => (value) => setEdits((current) => ({ ...current, [link]: { ...current[link], [key]: value } }));

  if (state.status === "loading" && !kit?.link) return null;
  if (!chosen || !qr || !templates) return null;
  return (
    <section className="keyword-rank-panel review-request-panel" aria-labelledby="review-request-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Reviews</p>
        <h2 id="review-request-title">
          Ask every customer for a review <HelpLink article="get-reviews" label="Reviews" />
        </h2>
        <p>
          This link opens the review box for {name} on {site}. Send it after every visit or order, the same way to
          everyone. Review count and recency help you get found, and review sites drop reviews that were filtered or
          rewarded.
        </p>
        <DestinationPicker destinations={destinations} onChange={setDestination} value={chosen.id} />
        {multiLocation && reason && <p className="quiet-note review-location-reason">{reason}</p>}
      </div>
      <div className="review-request-body">
        <figure className="review-qr">
          <svg
            aria-label={`QR code that opens the ${site} review form for ${name}`}
            role="img"
            shapeRendering="crispEdges"
            viewBox={`0 0 ${qr.size} ${qr.size}`}
          >
            <rect fill="#fff" height={qr.size} width={qr.size} />
            <path d={qr.path} fill="#000" />
          </svg>
          <figcaption>Print it on receipts, at the counter or on the invoice.</figcaption>
          <button
            className="app-button-secondary"
            onClick={() => downloadCard(svgMarkup(qr), templates.card, name)}
            type="button"
          >
            Download printable card
          </button>
        </figure>
        <div className="review-request-copy">
          <div className="review-link-row">
            <input aria-label={`${site} review link`} readOnly translate="no" value={link} />
            <button className="app-button" onClick={async () => setLinkCopied(await copyText(link))} type="button">
              {linkCopied ? "Copied" : "Copy link"}
            </button>
          </div>
          <Template id="review-email" label="Email" onChange={edit("email")} rows={8} value={email} />
          <Template id="review-sms" label="Text message" onChange={edit("sms")} rows={3} value={sms} />
        </div>
      </div>
      {reportId && state.data && (
        <Suspense fallback={null}>
          <ReviewRequestSender
            data={state.data}
            destination={chosen.id}
            email={email}
            onData={(data) => setState({ status: "ready", data })}
            reportId={reportId}
            sms={sms}
            subject={templates.emailSubject}
          />
        </Suspense>
      )}
    </section>
  );
}
