import { Icon } from "./Icon.jsx";

export function HelpLink({ article, label }) {
  return (
    <a
      className="help-link"
      href={`/docs/${article}`}
      target="_blank"
      rel="noopener"
      aria-label={`Help: ${label}`}
      title={`Help: ${label}`}
      data-help-article={article}
    >
      <Icon name="help" size={18} />
    </a>
  );
}
