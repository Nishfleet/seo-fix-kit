import { reportServedError } from "../../../shared/served-error.js";
import { Card, Panel } from "../../components/look/Look.jsx";
import { newLookOn } from "../../lib/new-look.js";

export function ScoreRing({ report }) {
  if (reportServedError(report)) {
    return (
      <div className="score-ring not-scored" role="img" aria-label="Not scored: we got an error page, not the site">
        <strong>Not scored</strong>
      </div>
    );
  }
  const score = Number(report.score);
  const tone = score >= 90 ? "good" : score >= 70 ? "ok" : "bad";
  return (
    <div
      className={`score-ring ${tone}`}
      style={{ "--score": report.score }}
      role="img"
      aria-label={`SEO score ${report.score} out of 100`}
    >
      <strong>{report.score}</strong>
      <span>/100</span>
    </div>
  );
}

export function ServedErrorNotice({ report }) {
  const served = reportServedError(report);
  if (!served) return null;
  if (newLookOn()) {
    return (
      <Panel className="rnl-focal rnl-served-error" label="Why this report has no score">
        <Card title={served.title}>
          <p className="rnl-served-lead">{`We got an error page, not your site. ${served.message}`}</p>
          {served.nextStep && (
            <p>
              <strong>Next step:</strong> {served.nextStep}
            </p>
          )}
          <p className="nl-caption">
            Nothing was scored and no problems were marked fixed or new. Your earlier reports are unchanged.
          </p>
        </Card>
      </Panel>
    );
  }
  return (
    <section className="app-card served-error-card" aria-labelledby="served-error-title">
      <p className="beta-eyebrow">We got an error page, not your site</p>
      <h2 id="served-error-title">{served.title}</h2>
      {served.message && <p>{served.message}</p>}
      {served.nextStep && (
        <p>
          <strong>Next step:</strong> {served.nextStep}
        </p>
      )}
      <p className="quiet-note">
        Nothing on the site was graded, so this audit isn&rsquo;t scored and no problems were marked fixed or new. Your
        earlier reports are unchanged. Check again once the site loads.
      </p>
    </section>
  );
}
