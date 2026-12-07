import { Badge } from "../../components/AppStates.jsx";
import { PROVIDER_LABELS } from "../../../shared/ai-visibility.js";
import "./ai-sentiment-aspects.css";

const engineName = (key) => PROVIDER_LABELS[key] || key;

function rateTone(rate) {
  if (rate >= 50) return "bad";
  if (rate >= 25) return "warn";
  return "good";
}

function EngineTone({ byEngine }) {
  const rows = Object.entries(byEngine || {}).sort((a, b) => b[1].scored - a[1].scored);
  if (rows.length < 2) return null;
  return (
    <table className="log-bots aiv-grid">
      <caption>Tone by engine</caption>
      <thead>
        <tr>
          <th scope="col">Engine</th>
          <th scope="col">Positive</th>
          <th scope="col">Negative or mixed</th>
          <th scope="col">Answers</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([engine, row]) => (
          <tr key={engine}>
            <th scope="row">{engineName(engine)}</th>
            <td>{row.positiveRate}%</td>
            <td>
              <Badge tone={rateTone(row.negativeRate)}>{row.negativeRate}%</Badge>
            </td>
            <td>{row.scored}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Drivers({ drivers, brand }) {
  if (!drivers.length) return <p className="quiet-note">No aspect of {brand} drew a negative opinion this check.</p>;
  return (
    <table className="log-bots aiv-grid">
      <caption>Topics where answers judge you most harshly</caption>
      <thead>
        <tr>
          <th scope="col">Aspect</th>
          <th scope="col">{brand}</th>
          <th scope="col">Best competitor</th>
          <th scope="col">Engines</th>
          <th className="aiv-quotes" scope="col">
            What answers say
          </th>
        </tr>
      </thead>
      <tbody>
        {drivers.map((row) => (
          <tr key={row.aspect}>
            <th scope="row">{row.label}</th>
            <td>
              <Badge tone={rateTone(row.negativeRate)}>{row.negativeRate}% negative</Badge> {row.negative} of{" "}
              {row.mentions}
            </td>
            <td>{row.rival ? `${row.rival}, ${row.rivalNegativeRate}% negative` : "—"}</td>
            <td>{row.engines.map(engineName).join(", ")}</td>
            <td className="aiv-quotes">
              {row.examples.length ? row.examples.map((note) => `“${note}”`).join(" ") : "—"}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AspectGrid({ aspects }) {
  if (aspects.brands.length < 2) return null;
  return (
    <table className="log-bots aiv-grid">
      <caption>Every topic, you and your competitors</caption>
      <thead>
        <tr>
          <th scope="col">Aspect</th>
          {aspects.brands.map((name, index) => (
            <th key={name} scope="col">
              {index === 0 ? <strong>{name}</strong> : name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {aspects.rows.map((row) => (
          <tr key={row.aspect}>
            <th scope="row">{row.label}</th>
            {aspects.brands.map((name) => {
              const cell = row.byBrand[name];
              return <td key={name}>{cell ? `${cell.negative} of ${cell.mentions} negative` : "—"}</td>;
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function AiSentimentAspects({ sentiment, aspects, brand }) {
  const engines = Object.keys(sentiment?.byEngine || {}).length > 1;
  if (!aspects && !engines) return null;
  return (
    <div className="aiv-local aiv-aspects">
      <h3>What drives negative opinions</h3>
      <p className="quiet-note">
        Opinions AI answers give about {brand} and your competitors, by topic, from the answers that name you.
      </p>
      {aspects && (
        <div className="aiv-table-wrap">
          <Drivers brand={brand} drivers={aspects.drivers} />
        </div>
      )}
      {engines && (
        <div className="aiv-table-wrap">
          <EngineTone byEngine={sentiment.byEngine} />
        </div>
      )}
      {aspects?.brands.length > 1 && (
        <div className="aiv-table-wrap">
          <AspectGrid aspects={aspects} />
        </div>
      )}
    </div>
  );
}
