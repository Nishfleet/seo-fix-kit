import { Unseen } from "../../components/Unseen.jsx";
import { rememberedIntegrationRows } from "../../lib/report-shape.js";
/** @description The rows the Integrations list draws, in order. Their names and descriptions are fixed, so the loading
 * shape can set them unseen and wrap exactly as the list will. */
export const INTEGRATION_ROWS = /** @type {const} */ ([
  {
    mark: "google",
    name: "Google Search Console and Analytics",
    text: "Real queries, clicks and conversions in every audit."
  },
  { mark: "bing", name: "Bing Webmaster Tools", text: "Links pointing at your pages, checked every audit." },
  { mark: "microsoft", name: "Microsoft Advertising", text: "Wasted spend and negative keywords." },
  { mark: "openai", name: "ChatGPT ads", text: "ChatGPT ad spend next to how often ChatGPT names you." },
  { mark: "highlevel", name: "HighLevel", text: "Widget leads become contacts and opportunities." },
  { mark: "cms", name: "Your CMS", text: "Publish fixes to WordPress, Ghost, Contentful and more." },
  { mark: "github", name: "GitHub", text: "Open a pull request from a report’s fixes." }
]);

/** @returns the rows this server offers, none until the session has said, so no row is drawn and then taken away. */
function rememberedRows() {
  const marks = rememberedIntegrationRows();
  return marks ? INTEGRATION_ROWS.filter((row) => marks.includes(row.mark)) : [];
}

/** @param {{ children: import("react").ReactNode, label?: string }} props
 * The Integrations card around its rows; with a label it announces itself as loading. */
export function IntegrationsCard({ children, label }) {
  return (
    <section
      aria-busy={label ? true : undefined}
      aria-label={label}
      aria-labelledby={label ? undefined : "integrations-title"}
      className="app-card"
      role={label ? "status" : undefined}
    >
      <div className="app-card-head">
        <div>
          <h2 id={label ? undefined : "integrations-title"}>Integrations</h2>
          <p className="app-card-subtle">
            What’s connected, and where to set it up.{" "}
            <a className="inline-link sentence-link" href="/integrations">
              All integrations
            </a>
          </p>
        </div>
      </div>
      <ul
        aria-hidden={label ? true : undefined}
        className={`settings-list ${label ? "integrations-shape nl-unseen" : "integrations-list"}`}
        inert={label ? true : undefined}
      >
        {children}
      </ul>
    </section>
  );
}

/** @param {{ label: string }} props */
export function IntegrationsShape({ label }) {
  return (
    <IntegrationsCard label={label}>
      {rememberedRows().map((row) => (
        <li key={row.mark}>
          <span className="integrations-mark nl-loading-bar" />
          <span className="integrations-text">
            <b>
              <Unseen>{row.name}</Unseen>
            </b>
            <span className="app-card-subtle">
              <Unseen>{row.text}</Unseen>
            </span>
          </span>
          <span className="integrations-list-end">
            <span className="integrations-state">
              <Unseen>Not connected</Unseen>
            </span>
            <span className="inline-link">
              <Unseen>Set up</Unseen>
            </span>
          </span>
        </li>
      ))}
    </IntegrationsCard>
  );
}
