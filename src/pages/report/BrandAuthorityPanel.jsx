import { Metric } from "../../components/Metric.jsx";

const TIPS = {
  wikidata:
    "Create a Wikidata item with your name, description, official website and social profiles, citing an independent source. It must meet Wikidata's notability rules.",
  wikipedia:
    "A Wikipedia article needs independent, reliable coverage of your brand. Earn press and reviews first; don't write it yourself.",
  languages: "Articles in more languages follow coverage in those markets.",
  views: "Readers follow coverage: press, launches and talks that people search for afterwards.",
  profiles:
    "List your official profiles (LinkedIn, X, YouTube, GitHub, Crunchbase, Product Hunt and so on) in sameAs on your homepage Organization schema.",
  youtube: "Link your YouTube channel in sameAs and publish regularly. AI answers often cite YouTube."
};

export default function BrandAuthorityPanel({ authority }) {
  const next = authority.signals.filter((signal) => authority.next.includes(signal.key));
  return (
    <section className="ai-readiness-panel" aria-labelledby="brand-authority-title">
      <div className="section-heading">
        <p className="beta-eyebrow">Brand authority</p>
        <h2 id="brand-authority-title">Brand authority {authority.score}/100</h2>
        <p>
          How easily search engines and AI assistants can confirm who you are: a Wikidata item, a Wikipedia article and
          its readers, official profiles you link, and your YouTube channel. These come from free public sources, never
          from Google search.
        </p>
      </div>
      <div className="ai-readiness-metrics" aria-label="Brand authority signals">
        {authority.signals.map((signal) => (
          <Metric
            key={signal.key}
            label={signal.label}
            tone={signal.points === signal.max ? "good" : undefined}
            value={`${signal.points}/${signal.max}`}
          />
        ))}
      </div>
      <ul>
        {authority.signals.map((signal) => (
          <li key={signal.key}>
            <strong>{signal.label}:</strong> {signal.detail}
          </li>
        ))}
      </ul>
      {authority.missing?.length > 0 && (
        <>
          <h3>Profiles worth adding</h3>
          <p>
            Free profiles that fit this kind of site and aren't linked yet. Create each one under your brand name, then
            add its URL to sameAs so assistants can match it to you.
          </p>
          <ul>
            {authority.missing.map((item) => (
              <li key={item.network}>
                <a href={item.url} target="_blank" rel="noopener noreferrer">
                  {item.network}
                </a>
                : {item.why}
              </li>
            ))}
          </ul>
        </>
      )}
      {next.length > 0 && (
        <>
          <h3>What would raise it most</h3>
          <ul>
            {next.map((signal) => (
              <li key={signal.key}>{TIPS[signal.key]}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
