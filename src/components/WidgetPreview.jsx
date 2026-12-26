import "./widget-preview.css";

/** @param {{ newLook?: boolean, areas?: string[] | null }} props
 *   areas, when given, draws the result a visitor gets: their top problems from those areas, or from any area */
export function WidgetPreview({ newLook = false, areas = null }) {
  return (
    <figure className="audit-widget-preview" aria-label="What visitors see">
      <div aria-hidden="true" className="audit-widget-preview-box">
        <strong>How healthy is your site’s SEO?</strong>
        <span>Get a free score and the top problems to fix in about 30 seconds.</span>
        <span className="audit-widget-preview-label">Website</span>
        <span className="audit-widget-preview-field">yourwebsite.com</span>
        <span className="audit-widget-preview-label">Email</span>
        <span className="audit-widget-preview-field">you@company.com</span>
        <span className="audit-widget-preview-button">Check my site</span>
      </div>
      {areas && (
        <p className="audit-widget-preview-areas">
          {areas.length
            ? `Then their score and top problems in ${areas.join(", ")}.`
            : "Then their score and biggest problems from any area."}
        </p>
      )}
      <figcaption>
        {newLook
          ? "What visitors see on your site. The button takes your report brand colour."
          : "What visitors see on your site"}
      </figcaption>
    </figure>
  );
}
