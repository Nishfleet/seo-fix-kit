import { useEffect, useState } from "react";
import { tableCsv, tableFilename, tableTsv } from "../../shared/table-csv.js";
import { copyText } from "../lib/browser.js";

function download(filename, rows) {
  save(filename, new Blob([tableCsv(rows)], { type: "text/csv;charset=utf-8" }));
}

async function downloadExcel(filename, rows, label) {
  const { XLSX_TYPE, xlsxWorkbook } = await import("../../shared/xlsx.js");
  const sheet = String(label || "Sheet 1").replace(/^./, (first) => first.toUpperCase());
  save(filename.replace(/\.csv$/, ".xlsx"), new Blob([xlsxWorkbook([{ name: sheet, rows }])], { type: XLSX_TYPE }));
}

function save(filename, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function TableExport({ filename, rows, label = "table", title = "", className = "" }) {
  const [status, setStatus] = useState(/** @type {import("react").ReactNode} */ (""));
  useEffect(() => {
    if (!status) return undefined;
    const timer = window.setTimeout(() => setStatus(""), 4000);
    return () => window.clearTimeout(timer);
  }, [status]);
  if (!Array.isArray(rows) || rows.length < 2) return null;
  const count = rows.length - 1;
  const file = tableFilename(filename);
  return (
    <div className={`table-export${className ? ` ${className}` : ""}`} role="group" aria-label={`Export ${label}`}>
      {title && <span className="table-export-title">{title}</span>}
      <button
        className="table-export-button"
        onClick={() => download(file, rows)}
        title={`Download ${file}. Opens in Excel, Numbers or Google Sheets.`}
        type="button"
      >
        Download CSV
      </button>
      <button
        className="table-export-button"
        onClick={() => downloadExcel(file, rows, label).catch(() => setStatus("Couldn’t build the Excel file."))}
        title={`Download ${file.replace(/\.csv$/, ".xlsx")} for Excel`}
        type="button"
      >
        Download Excel
      </button>
      <button
        className="table-export-button"
        onClick={async () =>
          setStatus(
            (await copyText(tableTsv(rows))) ? (
              <>
                Copied {count} {count === 1 ? "row" : "rows"}. Paste into a Google Sheet.
              </>
            ) : (
              "Couldn’t copy. Download the CSV instead."
            )
          )
        }
        title="Copy the table, then paste it into Google Sheets"
        type="button"
      >
        Copy for Sheets
      </button>
      <span className="table-export-status" aria-live="polite">
        {status}
      </span>
    </div>
  );
}
