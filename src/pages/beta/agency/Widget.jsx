import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import StatusMessage from "../../../StatusMessage.jsx";
import { LoadError, SkeletonRows } from "../../../components/AppStates.jsx";
import { disableAuditWidget, enableAuditWidget } from "../../../lib/requests.js";
import { queryKeys } from "../../../lib/queries.js";
import { GhostView } from "../../../components/GhostView.jsx";
import { get, send, KEYS } from "./helpers.js";
import { Link } from "../../../lib/router.jsx";
import { WidgetPreview } from "../../../components/WidgetPreview.jsx";
import { BusyButton } from "../../../components/BusyButton.jsx";
import { busyControl } from "../../../lib/busy-control.js";

export function WidgetTab() {
  const queryClient = useQueryClient();
  const widget = useQuery({ queryKey: KEYS.widget, queryFn: () => get("/api/agency/widget") });
  const save = useMutation({
    mutationFn: (/** @type {string[]} */ areas) => send("PUT", "/api/agency/widget", { areas }),
    onSuccess: (data) =>
      queryClient.setQueryData(KEYS.widget, (/** @type {Record<string, unknown>} */ old) => ({
        ...old,
        areas: data.areas
      }))
  });
  if (widget.isPending) return <SkeletonRows rows={2} label="Loading the lead widget" />;
  if (widget.isError) return <LoadError error={widget.error} onRetry={() => widget.refetch()} />;
  const chosen = new Set(widget.data.areas);
  const toggle = (area) => {
    const next = new Set(chosen);
    if (next.has(area)) next.delete(area);
    else next.add(area);
    save.mutate([...next]);
  };
  return (
    <>
      <section className="app-card" aria-labelledby="agency-widget-checks">
        <div className="app-card-head">
          <h2 id="agency-widget-checks">Problems your widget shows</h2>
        </div>
        <p className="app-card-text">
          Pick the areas you sell. Visitors see their top problems from these areas only. Leave all off to show the
          biggest problems from any area.
        </p>
        {!widget.data.active && (
          <StatusMessage tone="info">
            Turn the widget on under <Link to="/beta/developers/widget">Developers, Audit widget</Link> first.
          </StatusMessage>
        )}
        <fieldset className="agency-areas" {...busyControl(save.isPending)}>
          <legend className="sr-only">Areas</legend>
          {widget.data.allAreas.map((area) => (
            <label key={area}>
              <input checked={chosen.has(area)} onChange={() => toggle(area)} type="checkbox" />
              {area}
            </label>
          ))}
        </fieldset>
        {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
      </section>
      <section className="app-card" aria-labelledby="agency-widget-crm">
        <div className="app-card-head">
          <h2 id="agency-widget-crm">Send leads to your CRM</h2>
        </div>
        <p className="app-card-text">
          Every lead is emailed to you. To send it to HubSpot, Pipedrive, a Google Sheet or anything else, add a webhook
          under <Link to="/beta/developers/widget">Developers, Audit widget</Link>. It gets a signed lead.created event
          with the email, site, score and top problems. In Zapier, paste a “Catch Hook” URL there. A Slack or Teams
          webhook posts the lead to your channel.
        </p>
      </section>
    </>
  );
}

/** @param {{ ghost?: boolean }} props ghost draws the loading shape without asking for the widget */
export function WidgetNew({ ghost = false }) {
  const queryClient = useQueryClient();
  const widget = useQuery({ queryKey: KEYS.widget, queryFn: () => get("/api/agency/widget"), enabled: !ghost });
  const save = useMutation({
    mutationFn: (/** @type {string[]} */ areas) => send("PUT", "/api/agency/widget", { areas }),
    onSuccess: (data) =>
      queryClient.setQueryData(KEYS.widget, (/** @type {Record<string, unknown>} */ old) => ({
        ...old,
        areas: data.areas
      }))
  });
  const power = useMutation({
    mutationFn: (/** @type {boolean} */ on) => (on ? enableAuditWidget() : disableAuditWidget()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: KEYS.widget });
      queryClient.invalidateQueries({ queryKey: queryKeys.auditWidget });
    }
  });
  if (!ghost && widget.isError) return <LoadError error={widget.error} onRetry={() => widget.refetch()} />;
  const pending = ghost || widget.isPending;
  const data = pending ? GHOST_WIDGET : widget.data;
  const chosen = new Set(data.areas);
  const toggle = (area) => {
    const next = new Set(chosen);
    if (next.has(area)) next.delete(area);
    else next.add(area);
    save.mutate([...next]);
  };
  const rows = (
    <div className="agency-nl-rows">
      <div className="agency-nl-setting">
        <div>
          <h2 id="agency-widget-title">Widget</h2>
          <p>An audit box on your site that turns visitors into leads.</p>
          <p className="agency-nl-switch-state">
            {data.active
              ? "On. Visitors can run an audit from the box on your site."
              : "Off. Visitors can't run an audit from the box."}
          </p>
        </div>
        <div className="agency-nl-setting-control">
          <BusyButton
            aria-checked={data.active}
            aria-labelledby="agency-widget-title"
            className={`app-switch${data.active ? " on" : ""}`}
            disabled={power.isPending}
            onClick={() => power.mutate(!data.active)}
            role="switch"
            type="button"
          >
            <span aria-hidden="true" />
          </BusyButton>
          {data.active && (
            <Link className="agency-nl-text-link" to="/beta/developers/widget">
              Embed code and style
            </Link>
          )}
          {power.error && <StatusMessage tone="error">{power.error.message}</StatusMessage>}
        </div>
      </div>
      <div className="agency-nl-setting">
        <div>
          <h2>Problems it shows</h2>
          <p>Pick the areas you sell. With none picked, visitors see their biggest problems from any area.</p>
        </div>
        <div className="agency-nl-setting-control">
          <WidgetPreview areas={data.areas} newLook />
          <div className="agency-nl-area-groups">
            {areaGroups(data.allAreas).map(({ title, areas }) => (
              <fieldset className="agency-nl-areas" key={title} {...busyControl(save.isPending)}>
                <legend>{title}</legend>
                {areas.map((area) => (
                  <label key={area}>
                    <input checked={chosen.has(area)} onChange={() => toggle(area)} type="checkbox" />
                    {area}
                  </label>
                ))}
              </fieldset>
            ))}
          </div>
          {save.error && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
        </div>
      </div>
      <div className="agency-nl-setting">
        <div>
          <h2>Where leads go</h2>
          <p>Every lead is emailed to you with their site, score and top problems.</p>
        </div>
        <div className="agency-nl-setting-control agency-nl-setting-stack">
          <Link className="agency-nl-text-link" to="/beta/developers/widget">
            Send them to a CRM with a webhook
          </Link>
          <span className="agency-nl-muted">
            HubSpot, Pipedrive, a Google Sheet, Zapier’s Catch Hook, Slack or Teams. Each gets a signed lead.created
            event.
          </span>
        </div>
      </div>
    </div>
  );
  return pending ? <GhostView label="Loading the lead widget">{rows}</GhostView> : rows;
}

const AREA_GROUPS = [
  { title: "Getting found", areas: ["Indexing", "Search snippets", "Google listings", "Structured data", "Links"] },
  { title: "Site health", areas: ["Speed", "Security", "Page structure", "Content quality"] },
  { title: "AI and ads", areas: ["AI crawler access", "AI answers", "Paid ads"] }
];

function areaGroups(all) {
  const known = new Set(AREA_GROUPS.flatMap((group) => group.areas));
  const groups = AREA_GROUPS.map((group) => ({ ...group, areas: group.areas.filter((area) => all.includes(area)) }));
  const rest = all.filter((area) => !known.has(area));
  return [...groups, { title: "Other", areas: rest }].filter((group) => group.areas.length);
}

const GHOST_WIDGET = { active: false, areas: [], allAreas: AREA_GROUPS.flatMap((group) => group.areas) };
