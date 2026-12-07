import { lazy, Suspense, useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { reviewPolicyProblems } from "../../../shared/review-requests.js";
import { copyText } from "../../lib/browser.js";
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

export default function ReviewRequestPanel({ kit, reportId = "" }) {
  const qr = useMemo(() => qrMatrix(kit.link), [kit.link]);
  const [email, setEmail] = useState(kit.templates.emailBody);
  const [sms, setSms] = useState(kit.templates.sms);
  const [linkCopied, setLinkCopied] = useState(false);
  const name = kit.businessName || "your business";
  return (
    <section className="keyword-rank-panel review-request-panel" aria-labelledby="review-request-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Reviews</p>
        <h2 id="review-request-title">
          Ask every customer for a Google review <HelpLink article="get-reviews" label="Reviews" />
        </h2>
        <p>
          This link opens the review box for {name} on Google. Send it after every visit or order, the same way to
          everyone. Review count and recency feed the local pack, and Google drops reviews that were filtered or
          rewarded.
        </p>
      </div>
      <div className="review-request-body">
        <figure className="review-qr">
          <svg
            aria-label={`QR code that opens the Google review form for ${name}`}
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
            onClick={() => downloadCard(svgMarkup(qr), kit.templates.card, name)}
            type="button"
          >
            Download printable card
          </button>
        </figure>
        <div className="review-request-copy">
          <div className="review-link-row">
            <input aria-label="Google review link" readOnly translate="no" value={kit.link} />
            <button className="app-button" onClick={async () => setLinkCopied(await copyText(kit.link))} type="button">
              {linkCopied ? "Copied" : "Copy link"}
            </button>
          </div>
          <Template id="review-email" label="Email" onChange={setEmail} rows={8} value={email} />
          <Template id="review-sms" label="Text message" onChange={setSms} rows={3} value={sms} />
        </div>
      </div>
      {reportId && (
        <Suspense fallback={null}>
          <ReviewRequestSender email={email} reportId={reportId} sms={sms} subject={kit.templates.emailSubject} />
        </Suspense>
      )}
    </section>
  );
}
