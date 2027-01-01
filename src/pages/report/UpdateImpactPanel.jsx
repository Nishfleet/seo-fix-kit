import { forCount } from "../../../shared/for-count.js";
const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeZone: "UTC" });
const formatDate = (day) => (day ? DAY.format(new Date(`${day}T00:00:00Z`)) : "");

const KIND = { core: "Core update", spam: "Spam update", helpful: "Helpful content", reviews: "Reviews update" };

function change(metric) {
  if (metric.change === null || metric.change === undefined) return "";
  const sign = metric.change > 0 ? "+" : "";
  return metric.changeUnit === "points"
    ? forCount(Math.abs(metric.change), `${sign}1 pt`, `${sign}${metric.change} pts`)
    : `${sign}${metric.change}%`;
}

function status(card) {
  if (card.state === "rolling")
    return card.judgeAfter
      ? `Still rolling. Judge it after ${formatDate(card.judgeAfter)}.`
      : "Still rolling. Judge it 7 days after Google says it has finished.";
  if (card.state === "settling")
    return `Finished rolling out. Rankings settle for a week: judge it after ${formatDate(card.judgeAfter)}.`;
  return card.metrics.length
    ? "28 days before it started against the 28 days from a week after it finished."
    : "Finished. Not enough stored data either side of it to compare yet.";
}

export default function UpdateImpactPanel({ cards }) {
  return (
    <section className="keyword-rank-panel update-impact-panel" aria-labelledby="update-impact-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Google updates</p>
        <h2 id="update-impact-title">Did the latest Google updates move you?</h2>
        <p>
          Judging an update while it rolls out gives false alarms. Each card waits until a week after Google says it
          finished, then compares before and after.
        </p>
      </div>
      <div className="update-impact-grid">
        {cards.map((card) => (
          <article className="update-impact-card" key={card.id}>
            <p className="beta-eyebrow">{KIND[card.kind] || "Ranking update"}</p>
            <h3>
              {card.url ? (
                <a href={card.url} rel="noreferrer" target="_blank">
                  {card.name}
                </a>
              ) : (
                card.name
              )}
            </h3>
            <p className="quiet-note">{status(card)}</p>
            {card.metrics.length > 0 && (
              <table className="update-impact-table">
                <thead>
                  <tr>
                    <th scope="col">Measure</th>
                    <th scope="col">Before</th>
                    <th scope="col">After</th>
                    <th scope="col">Change</th>
                  </tr>
                </thead>
                <tbody>
                  {card.metrics.map((metric) => (
                    <tr key={metric.key}>
                      <th scope="row">{metric.label}</th>
                      <td>
                        {metric.before}
                        {metric.unit || ""}
                      </td>
                      <td>
                        {metric.after}
                        {metric.unit || ""}
                      </td>
                      <td className={metric.change < 0 ? "is-lost" : metric.change > 0 ? "is-live" : ""}>
                        {change(metric)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
