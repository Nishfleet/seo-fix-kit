const COLUMNS = ["Tool", "Worked", "Failed", "Other", "Failures by kind"];

/** @param {{ tools?: Array<{ tool: string, ok: number, failed: number, other: number, failures: string }> }} props */
export function FreeToolHealth({ tools = [] }) {
  return (
    <section className="admin-panel" aria-labelledby="free-tool-health-title">
      <div className="section-heading admin-heading">
        <div>
          <p className="beta-eyebrow">Free tools</p>
          <h2 id="free-tool-health-title">Free check and live tools, last 24 hours</h2>
        </div>
      </div>
      {tools.length ? (
        <table className="search-performance-table">
          <caption className="visually-hidden">Runs of each free tool in the last 24 hours</caption>
          <thead>
            <tr>
              {COLUMNS.map((label) => (
                <th key={label} scope="col">
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {tools.map((row) => (
              <tr key={row.tool} data-failing={row.failed > row.ok ? "true" : undefined}>
                <th scope="row">{row.tool}</th>
                <td>{row.ok}</td>
                <td>{row.failed}</td>
                <td>{row.other}</td>
                <td>{row.failures || "None"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="quiet-note">No free check or live tool has run in the last 24 hours.</p>
      )}
    </section>
  );
}
