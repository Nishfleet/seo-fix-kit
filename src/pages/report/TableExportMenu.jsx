import { TableExport } from "../../components/TableExport.jsx";
import { ReportMenu } from "./ReportMenu.jsx";

export function TableExportMenu({ children = null, filename, rows, label = "table", title = "" }) {
  if (!Array.isArray(rows) || rows.length < 2) return null;
  return (
    <div className="table-export-menu">
      <ReportMenu label={`Export ${label}`}>
        {children}
        <TableExport className="report-menu-field" filename={filename} label={label} rows={rows} title={title} />
      </ReportMenu>
    </div>
  );
}
