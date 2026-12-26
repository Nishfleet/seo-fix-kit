/** @param {{ limits: { pageUrl: string, reason: string }[] }} props the pages undo can't put back on the live site */
export default function UndoLimits({ limits }) {
  return (
    <div className="cms-note cms-error" role="alert">
      <p>Undo won&rsquo;t finish everything. Our change stays live on:</p>
      <ul>
        {limits.map((limit) => (
          <li key={limit.pageUrl}>
            <strong>{limit.pageUrl}</strong>: {limit.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}
