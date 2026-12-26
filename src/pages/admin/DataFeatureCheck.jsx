import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { postAdminDataFeatureCheck } from "../../lib/requests.js";
import { BusyButton } from "../../components/BusyButton.jsx";

const COLUMNS = ["Feature", "Result", "Detail", "Cost", "Time"];

const money = (value) => (value === null || value === undefined ? "–" : `$${Number(value).toFixed(4)}`);
const seconds = (ms) => `${((Number(ms) || 0) / 1000).toFixed(1)}s`;

export function DataFeatureCheck() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);

  async function run() {
    setBusy(true);
    setError("");
    try {
      setResult(await postAdminDataFeatureCheck());
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <p className="quiet-note">
        Makes one small live call to each switched-on AI engine and each DataForSEO product the app uses: rank tracking,
        AI Mode, keyword volumes, keyword research, backlinks and AI search volume. Run it right after adding or topping
        up a key. DataForSEO costs a few cents in total; up to 5 runs a day.
      </p>
      <BusyButton className="action-link" disabled={busy} onClick={run} type="button">
        {busy ? "Checking…" : "Run live data check"}
      </BusyButton>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
      {result && (
        <>
          <p className="quiet-note">
            {result.passed} passed, {result.failed} failed. DataForSEO spent {money(result.dataForSeoUsd)}.
          </p>
          <div className="search-performance-scroll">
            <table className="search-performance-table">
              <caption className="visually-hidden">Live check of each data feature</caption>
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
                {result.checks.map((check) => (
                  <tr key={check.key} data-failing={check.ok ? undefined : "true"}>
                    <th scope="row">{check.label}</th>
                    <td>{check.ok ? "Works" : "Failed"}</td>
                    <td>{check.detail}</td>
                    <td>{money(check.usd)}</td>
                    <td>{seconds(check.ms)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
