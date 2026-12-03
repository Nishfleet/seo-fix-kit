const repairActionImplementationPackUrl = (reportId, actionId) =>
  `/api/reports/${encodeURIComponent(reportId)}/repair-actions/${encodeURIComponent(actionId)}/implementation.md`;

const repairActionProofReceiptUrl = (reportId, actionId) =>
  `/api/reports/${encodeURIComponent(reportId)}/repair-actions/${encodeURIComponent(actionId)}/proof.md`;

function repairActionImplementationPackAvailable(maybeAction) {
  const action = maybeAction || {};
  const approvalState = action.approvalState || action.approval_state || "";
  const executionState = action.executionState || action.execution_state || "";
  return Boolean(action.id && (approvalState === "approved" || executionState === "applied"));
}

function repairActionProofReceiptAvailable(maybeAction) {
  const action = maybeAction || {};
  const approvalState = action.approvalState || action.approval_state || "";
  const executionState = action.executionState || action.execution_state || "";
  const rerunState = action.rerunState || action.rerun_state || "";
  const rerunReportId = action.rerunReportId || action.rerun_report_id || "";
  return Boolean(
    action.id && approvalState === "approved" && executionState === "applied" && rerunState === "fixed" && rerunReportId
  );
}

export {
  repairActionImplementationPackAvailable,
  repairActionImplementationPackUrl,
  repairActionProofReceiptAvailable,
  repairActionProofReceiptUrl
};
