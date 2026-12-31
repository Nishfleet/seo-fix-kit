import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../StatusMessage.jsx";
import { EmptyState, LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { CodeBlock } from "../../components/CodeBlock.jsx";
import { CopyButton } from "../../components/CopyButton.jsx";
import { formatDate, safeHostnameLabel } from "../../lib/format.js";
import { useNewLook } from "../../lib/new-look.js";
import { queryKeys } from "../../lib/queries.js";
import { disableAuditWidget, enableAuditWidget, fetchAuditWidget } from "../../lib/requests.js";
import { WidgetPreview } from "../../components/WidgetPreview.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";

export function AuditWidgetCard() {
  const newLook = useNewLook();
  const queryClient = useQueryClient();
  const widgetQuery = useQuery({ queryKey: queryKeys.auditWidget, queryFn: fetchAuditWidget });
  const onSuccess = (data) => queryClient.setQueryData(queryKeys.auditWidget, data);
  const turnOn = useMutation({ mutationFn: enableAuditWidget, onSuccess });
  const turnOff = useMutation({ mutationFn: disableAuditWidget, onSuccess });
  const widget = widgetQuery.data?.widget || null;
  const locked = widgetQuery.data?.unlocked === false;
  const leads = widgetQuery.data?.leads || [];
  const error = turnOn.error || turnOff.error;
  const failure = error && <StatusMessage tone="error">{error.message}</StatusMessage>;

  return (
    <section className="app-card audit-widget-card" aria-labelledby="audit-widget-title">
      <div className="app-card-head">
        <div>
          <h2 id="audit-widget-title">Audit widget</h2>
          <p className="app-card-subtle">
            Put a free SEO check on your own site. Visitors enter their site and email, see their score and top
            problems, and you get the lead by email. It uses your report branding.
            {locked && " Included with Agency Workspace."}
          </p>
        </div>
        {locked && (
          <div className="app-card-actions">
            <a className="app-button-secondary" href="/pricing#plans">
              See Agency Workspace
            </a>
          </div>
        )}
        {newLook && widgetQuery.isPending && (
          <div aria-hidden="true" className="app-card-actions">
            <span className="nl-loading-bar audit-widget-action-shape" />
          </div>
        )}
        {widgetQuery.isSuccess && !widget && !locked && (
          <div className="app-card-actions">
            <BusyButton
              className="app-button"
              disabled={turnOn.isPending}
              onClick={() => turnOn.mutate()}
              type="button"
            >
              {turnOn.isPending ? "Turning on…" : "Get the widget"}
            </BusyButton>
          </div>
        )}
      </div>
      {newLook && !widgetQuery.isError && !widget && <WidgetPreview newLook={newLook} />}
      {widgetQuery.isPending &&
        (newLook ? (
          <p aria-label="Loading your audit widget" className="nl-visually-hidden" role="status" />
        ) : (
          <SkeletonRows rows={1} label="Loading your audit widget" />
        ))}
      {widgetQuery.isError && <LoadError error={widgetQuery.error} onRetry={() => widgetQuery.refetch()} />}
      {!widget && failure}
      {widget && (
        <>
          <CodeBlock code={widget.embedCode} copy={false} />
          <div className="audit-widget-actions">
            <CopyButton className="app-button" label="Copy embed code" value={widget.embedCode} />
            <a className="app-button-secondary" href={widget.url} rel="noreferrer" target="_blank">
              Preview
            </a>
            <BusyButton
              className="text-button"
              disabled={turnOff.isPending}
              onClick={() => turnOff.mutate()}
              type="button"
            >
              Turn off widget
            </BusyButton>
          </div>
          {failure}
          <h3 className="audit-widget-leads-title">{`Leads (${leads.length})`}</h3>
          {leads.length ? (
            <ul className="audit-widget-leads" aria-label="Widget leads">
              {leads.map((lead) => (
                <li key={`${lead.email}-${lead.createdAt}`}>
                  <a href={`mailto:${lead.email}`}>{lead.email}</a>
                  <span>{safeHostnameLabel(lead.url)}</span>
                  <span>{lead.score == null ? "Check didn’t finish" : `${lead.score}/100`}</span>
                  <span>{formatDate(lead.createdAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState art="client" icon="search">
              No leads yet. Add the embed code to a page on your site.
            </EmptyState>
          )}
        </>
      )}
    </section>
  );
}
