import { dataAge } from "../lib/format.js";

export default function DataAge({ sources }) {
  const rows = sources.filter((row) => row.at && dataAge(row.at));
  if (!rows.length) return null;
  return (
    <p className="quiet-note data-age">
      {rows.map((row, index) => (
        <span key={row.label}>
          {index > 0 && " · "}
          {row.label}: <time dateTime={row.at}>{dataAge(row.at)}</time>
        </span>
      ))}
    </p>
  );
}
