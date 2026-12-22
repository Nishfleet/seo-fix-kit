import { TableExport } from "../../components/TableExport.jsx";
import { ReportMenu } from "./ReportMenu.jsx";

export function TableExportMenu(props) {
  const rows = props.rows;
  if (!Array.isArray(rows) || rows.length < 2) return null;
  return (
    <div className="table-export-menu">
      <ReportMenu label={`Export ${props.label || "table"}`}>
        <TableExport {...props} className="report-menu-field" />
      </ReportMenu>
    </div>
  );
}
