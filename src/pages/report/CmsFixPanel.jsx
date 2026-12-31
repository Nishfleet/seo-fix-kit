import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { ConfirmButton } from "../../components/ConfirmButton.jsx";
import { focusInPlace } from "../../lib/focus-in-place.js";
import { lazyWithPreload } from "../../lib/lazy-with-preload.js";
import { shortDate } from "../../lib/look-date.js";
import { useFocusRequest, useFocusResult } from "../../lib/use-focus-result.js";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { queryKeys } from "../../lib/queries.js";
import { useNavigate } from "../../lib/router-hooks.js";
import { cmsFixAction, disconnectCms, loadCmsFixes, startCmsConnection } from "../../lib/requests.js";
import { toast } from "../../lib/toast.js";
import { isFieldError, useFieldErrors } from "../../lib/use-field-errors.jsx";
import { EdgeFixes } from "./EdgeFixes.jsx";
import { refreshRepairWork } from "./repair-board-data.js";
import UninstallCheck from "./UninstallCheck.jsx";
import UndoLimits from "./UndoLimits.jsx";
import { Link } from "../../lib/router.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { handOnFocus } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";

const AiFixes = lazyWithPreload(() => import("./AiFixesPanel.jsx"));
const MoreConnect = lazyWithPreload(() => import("./MoreCmsConnect.jsx"));
const SiteTools = lazyWithPreload(() => import("./WordPressSiteTools.jsx"));
const Guided = lazyWithPreload(() => import("./GuidedSteps.jsx"));
const Templates = lazyWithPreload(() => import("./MetaTemplates.jsx"));
const Autopilot = lazyWithPreload(() => import("./AutopilotSettings.jsx"));
const AiFixesPanel = AiFixes.Component;
const MoreCmsConnect = MoreConnect.Component;
const WordPressSiteTools = SiteTools.Component;
const GuidedSteps = Guided.Component;
const MetaTemplates = Templates.Component;
const AutopilotSettings = Autopilot.Component;

/** @param {import("@tanstack/react-query").QueryClient} queryClient @param {string} reportId
 * @returns {Promise<true>} settles once the code of every part of the panel and the first data of each part it draws
 *   now are in, so the panel draws once, whole, instead of growing part by part; a part that fails to load is left to
 *   show its own error */
async function loadPanelParts(queryClient, reportId) {
  const data = await queryClient
    .ensureQueryData({ queryKey: queryKeys.cmsFixes(reportId), queryFn: () => loadCmsFixes(reportId) })
    .catch(() => null);
  if (!data?.unlocked) return true;
  const connection = data.connections?.[0];
  /** @param {{ preload: () => Promise<any> }} part @param {object | null} props */
  const warm = (part, props) =>
    part
      .preload()
      .then((module) => props && module.warm(queryClient, props))
      .catch(() => null);
  await Promise.all([
    warm(AiFixes, { reportId }),
    warm(Templates, { reportId }),
    warm(Autopilot, connection ? { reportId } : null),
    warm(SiteTools, connection?.provider === "wordpress" ? { reportId, connectionId: connection.id } : null),
    warm(MoreConnect, null),
    warm(Guided, null)
  ]);
  return true;
}

const PROVIDERS = {
  wordpress: "WordPress",
  shopify: "Shopify",
  webflow: "Webflow",
  ghost: "Ghost",
  contentful: "Contentful",
  sanity: "Sanity",
  hubspot: "HubSpot",
  wix: "Wix",
  bigcommerce: "BigCommerce",
  magento: "Magento",
  strapi: "Strapi",
  storyblok: "Storyblok",
  duda: "Duda",
  payload: "Payload",
  datocms: "DatoCMS"
};
const STATUS_LABELS = {
  applying: "Applying",
  applied: "Applied",
  failed: "Failed, nothing changed",
  partially_applied: "Partly applied",
  rolled_back: "Undone",
  partially_rolled_back: "Partly undone"
};

const rowKey = (row) => `${row.pageUrl}\u0000${row.key}`;

function pathOf(url) {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
}

function returnMessage() {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  if (params.get("cms_error")) return { tone: "error", text: params.get("cms_error") };
  if (params.get("cms"))
    return { tone: "good", text: "Access approved. Preview the fixes next, and apply the ones you want." };
  return null;
}

const RETURN_PARAMS = ["cms", "cms_error"];

/** @description Once the panel has read a CMS connect return (?cms= or ?cms_error=) into its note, takes it out of the
 * address, so a reload, a copied link or a disconnect afterwards does not show the return again. */
function useClearedReturn() {
  const navigate = useNavigate();
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!RETURN_PARAMS.some((name) => url.searchParams.has(name))) return;
    for (const name of RETURN_PARAMS) url.searchParams.delete(name);
    navigate(`${url.pathname}${url.search}${url.hash}`, { replace: true });
  }, [navigate]);
}

const RERUN_WAITING = {
  queued: "waiting to start.",
  running: "running now."
};

/** @param {{ reportId: string, siteHost: string, providers: Record<string, boolean>, platform: string, focusRequest?: number }} props
 *   focusRequest moves focus to the form's first control each time it changes, as after a disconnect */
function ConnectForm({ reportId, siteHost, providers, platform, focusRequest = 0 }) {
  const [shop, setShop] = useState("");
  const fields = useFieldErrors();
  const first = useRef(/** @type {any} */ (null));
  useFocusRequest(focusRequest, () => focusInPlace(first.current));
  const start = useMutation({
    mutationFn: (/** @type {{ provider: string, body: Record<string, string> }} */ { provider, body }) =>
      startCmsConnection(provider, { reportId, ...body }),
    onSuccess: (data) => window.location.assign(data.authorizeUrl),
    onError: (caught, { provider }) => {
      if (provider === "shopify" && isFieldError(caught)) fields.setError("cms-shop", caught.message);
    }
  });
  /** @param {string} provider */
  const refusalFor = (provider) =>
    start.error &&
    start.variables?.provider === provider &&
    !(provider === "shopify" && isFieldError(start.error)) && (
      <p className="cms-note cms-error" role="alert">
        {start.error.message}
      </p>
    );
  const available = Object.keys(PROVIDERS).filter((provider) => providers?.[provider]);
  if (!available.length) return <p className="cms-note">One-click fixes in your CMS are switching on soon.</p>;
  const detected = available.includes(platform) ? platform : "";
  const primary = detected || (available.includes("wordpress") ? "wordpress" : "");
  const wordpressCard = available.includes("wordpress") && (
    <div className="cms-connect-option">
      <h3>WordPress</h3>
      <p>
        Install the free{" "}
        <a href="/downloads/seo-fix-kit-connector.zip" download>
          SEO Fix Kit Connector plugin
        </a>{" "}
        (Plugins, Add New, Upload), then approve access on your site. Works with Yoast, Rank Math, SEOPress and All in
        One SEO.
      </p>
      <BusyButton
        className="app-button"
        disabled={start.isPending}
        onClick={() => start.mutate({ provider: "wordpress", body: { siteUrl: `https://${siteHost}` } })}
        ref={primary === "wordpress" ? first : undefined}
        type="button"
      >
        Connect WordPress
      </BusyButton>
      {refusalFor("wordpress")}
    </div>
  );
  const shopifyCard = available.includes("shopify") && (
    <form
      {...fields.formProps}
      className="cms-connect-option"
      onSubmit={fields.guard((event) => {
        event.preventDefault();
        start.mutate({ provider: "shopify", body: { shop } });
      })}
    >
      <h3>Shopify</h3>
      <label htmlFor="cms-shop">Your store’s .myshopify.com address</label>
      <input
        {...fields.fieldProps("cms-shop", "Your store’s address")}
        onChange={(event) => setShop(event.target.value)}
        placeholder="your-store.myshopify.com"
        ref={primary === "shopify" ? first : undefined}
        required
        value={shop}
      />
      {fields.errorFor("cms-shop")}
      <BusyButton className="app-button" disabled={start.isPending} type="submit">
        Connect Shopify
      </BusyButton>
      {refusalFor("shopify")}
    </form>
  );
  const webflowCard = available.includes("webflow") && (
    <div className="cms-connect-option">
      <h3>Webflow</h3>
      <p>Approve the site published at {siteHost}.</p>
      <BusyButton
        className="app-button"
        disabled={start.isPending}
        onClick={() => start.mutate({ provider: "webflow", body: {} })}
        ref={primary === "webflow" ? first : undefined}
        type="button"
      >
        Connect Webflow
      </BusyButton>
      {providers?.webflowEu && (
        <BusyButton
          className="app-button app-button-secondary"
          disabled={start.isPending}
          onClick={() => start.mutate({ provider: "webflow", body: { region: "eu" } })}
          type="button"
        >
          Connect a site on Webflow EU hosting
        </BusyButton>
      )}
      {refusalFor("webflow")}
    </div>
  );
  /** @param {(provider: string) => boolean} pick */
  const cards = (pick) => (
    <>
      {pick("wordpress") && wordpressCard}
      {pick("shopify") && shopifyCard}
      {pick("webflow") && webflowCard}
      <MoreCmsConnect pick={pick} providers={providers} reportId={reportId} />
    </>
  );
  return (
    <div className="cms-connect-wordpress">
      {detected && <p className="cms-note">{`This site runs on ${PROVIDERS[detected]}.`}</p>}
      <div className="cms-connect">{cards((provider) => provider === primary)}</div>
      <details className="cms-other-cms">
        <summary ref={primary ? undefined : first}>Other CMS</summary>
        <div className="cms-connect">{cards((provider) => provider !== primary)}</div>
      </details>
    </div>
  );
}

const OPT_IN_KEYS = ["robots", "redirect", "robotsTxt", "crawlCleanup", "contentSignal"];

function lineDiff(before = "", after = "") {
  const old = String(before || "").split("\n");
  const next = String(after || "").split("\n");
  const oldSet = new Set(old);
  const nextSet = new Set(next);
  return [
    ...old.filter((line) => line.trim() && !nextSet.has(line)).map((line) => ({ sign: "-", line })),
    ...next.filter((line) => line.trim() && !oldSet.has(line)).map((line) => ({ sign: "+", line }))
  ];
}

function RobotsDiff({ before, after }) {
  const lines = lineDiff(before, after);
  if (!lines.length) return <p className="cms-before">No line changes.</p>;
  return (
    <pre className="cms-diff" aria-label="Changed robots.txt lines">
      {lines.map(({ sign, line }, index) => (
        <span className={sign === "+" ? "cms-diff-add" : "cms-diff-remove"} key={`${index}${sign}${line}`}>
          {sign} {line}
          {"\n"}
        </span>
      ))}
    </pre>
  );
}

function Preview({ reportId, connection, preview, onApplied, onLeftChanged, startRef }) {
  const [selected, setSelected] = useState(
    () =>
      new Set(
        preview.rows
          .filter((row) => row.changed && !OPT_IN_KEYS.includes(row.key) && !row.key.startsWith("link:"))
          .map((row) => rowKey(row))
      )
  );
  const [values, setValues] = useState(() => Object.fromEntries(preview.rows.map((row) => [rowKey(row), row.after])));
  const [publish, setPublish] = useState(false);
  const [publishAll, setPublishAll] = useState(false);
  const [error, setError] = useState(null);
  const apply = useMutation({
    mutationFn: () => {
      const rows = preview.rows.filter((row) => selected.has(rowKey(row)));
      return cmsFixAction(reportId, "apply", {
        connectionId: connection.id,
        ops: rows.map((row) => ({
          pageUrl: row.pageUrl,
          key: row.key,
          value: values[rowKey(row)],
          issueIds: row.issueIds
        })),
        expectedBefore: Object.fromEntries(rows.map((row) => [rowKey(row), row.before])),
        publish,
        publishAll
      });
    },
    onSuccess: onApplied,
    onError: (caught) => {
      setError({ text: caught.message, code: caught.payload?.code });
      if (caught.payload?.applicationId) onLeftChanged?.();
    }
  });
  const toggle = (key) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const unticked = preview.rows.length - selected.size;
  return (
    <div
      aria-label={`Preview of ${preview.rows.length} change${preview.rows.length === 1 ? "" : "s"}`}
      className="cms-preview"
      ref={startRef}
      role="group"
      tabIndex={-1}
    >
      {preview.rows.length === 0 && <p className="cms-note">No fixes in this report can be applied through the CMS.</p>}
      {preview.rows.length > 0 && (
        <ul className="cms-rows">
          {preview.rows.map((row) => {
            const key = rowKey(row);
            return (
              <li
                key={key}
                className={[row.changed ? "" : "cms-row-same", selected.has(key) ? "" : "cms-row-off"]
                  .filter(Boolean)
                  .join(" ")}
              >
                <label className="cms-row-check">
                  <input checked={selected.has(key)} onChange={() => toggle(key)} type="checkbox" />
                  <span>
                    <strong>{row.label}</strong> on {row.target.label || pathOf(row.pageUrl)}
                    {row.field ? ` (${row.field})` : ""}
                  </span>
                </label>
                {row.key === "robotsTxt" ? (
                  <RobotsDiff after={values[key]} before={row.before} />
                ) : (
                  <p className="cms-before">
                    <span>Now</span>{" "}
                    {row.before === null || row.before === undefined || row.before === "" ? (
                      "Not set"
                    ) : (
                      <del className="cms-old">{row.before}</del>
                    )}
                  </p>
                )}
                <label className="cms-after">
                  <span>New</span>
                  <textarea
                    aria-label={`New ${row.label} for ${pathOf(row.pageUrl)}`}
                    onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                    rows={row.key === "robotsTxt" ? 10 : row.key === "jsonLd" ? 4 : 2}
                    value={values[key] ?? ""}
                  />
                </label>
              </li>
            );
          })}
        </ul>
      )}
      {preview.unsupported.length > 0 && (
        <details className="cms-unsupported">
          <summary>{preview.unsupported.length} fix(es) need a hand edit</summary>
          <ul>
            {preview.unsupported.map((item) => (
              <li key={`${item.pageUrl}${item.key}`}>
                {pathOf(item.pageUrl)}: {item.reason}
                {item.copyText && (
                  <>
                    <pre className="code-block">{item.copyText}</pre>
                    <button
                      className="action-link"
                      onClick={() => navigator.clipboard?.writeText(item.copyText)}
                      type="button"
                    >
                      Copy
                    </button>
                    {item.editUrl && (
                      <a href={item.editUrl} rel="noreferrer" target="_blank">
                        Open the theme code editor
                      </a>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
      {preview.embedActivationUrl && (
        <p className="cms-note">
          Structured data on Shopify shows once you{" "}
          <a href={preview.embedActivationUrl} rel="noreferrer" target="_blank">
            turn on the SEO Fix Kit app embed
          </a>{" "}
          in your theme.
        </p>
      )}
      {["webflow", "duda"].includes(connection.provider) && (
        <label className="cms-row-check">
          <input checked={publish} onChange={(event) => setPublish(event.target.checked)} type="checkbox" />
          <span>
            Publish the site after applying (otherwise publish it yourself in {PROVIDERS[connection.provider]})
          </span>
        </label>
      )}
      {String(error?.code || "").endsWith("_UNPUBLISHED_CHANGES") && (
        <label className="cms-row-check">
          <input checked={publishAll} onChange={(event) => setPublishAll(event.target.checked)} type="checkbox" />
          <span>Yes, publish every unpublished change on the site too</span>
        </label>
      )}
      {error && (
        <p className="cms-note cms-error" role="alert">
          {error.text}
        </p>
      )}
      {preview.rows.length > 0 && (
        <div className="cms-apply-row">
          <BusyButton
            className="app-button"
            disabled={!selected.size || apply.isPending}
            onClick={() => apply.mutate()}
            type="button"
          >
            {apply.isPending ? (
              "Applying…"
            ) : (
              <>
                Apply {selected.size} change{selected.size === 1 ? "" : "s"}
              </>
            )}
          </BusyButton>
          {unticked > 0 && <span className="cms-unticked">{`${unticked} left unticked`}</span>}
        </div>
      )}
    </div>
  );
}

const UNDO_STEPS = { applied: 2, rolled_back: 0 };

function Application({ reportId, application, onChange, onRerun, focusOnArrival = false }) {
  const [error, setError] = useState("");
  const headline = useFocusWhenGone(UNDO_STEPS[application.status] ?? 1);
  const live = application.status === "applied" || application.status === "partially_applied";
  useFocusRequest(focusOnArrival, () => headline.current?.focus());
  const rerunStatus = application.rerun?.status || "";
  const rerunFailed =
    Boolean(application.rerun) &&
    !application.rerun.servedError &&
    rerunStatus !== "completed" &&
    !RERUN_WAITING[rerunStatus];
  const act = useMutation({
    mutationFn: (/** @type {string} */ action) => cmsFixAction(reportId, `${application.id}/${action}`),
    onSuccess: onChange,
    onError: (caught) => setError(caught.message)
  });
  const undoCheck = useMutation({
    mutationFn: () => cmsFixAction(reportId, `${application.id}/rollback?check=1`),
    onSuccess: (answer) => {
      if (!answer.limits?.length) act.mutate("rollback");
    },
    onError: (caught) => setError(caught.message)
  });
  const limits = undoCheck.data?.limits || [];
  const undo = () => {
    setError("");
    undoCheck.mutate();
  };
  const undoing = act.isPending || undoCheck.isPending;
  const fixed = (application.rerun?.issues || []).filter((issue) => issue.fixed).length;
  const storedDifferently =
    application.status === "applied" ? application.changes.filter((change) => change.requested !== undefined) : [];
  return (
    <li className="cms-application">
      <p ref={headline} tabIndex={-1}>
        <strong>{STATUS_LABELS[application.status] || application.status}</strong>: {application.changes.length} change
        {application.changes.length === 1 ? "" : "s"} in {PROVIDERS[application.provider]},{" "}
        {shortDate(application.createdAt)}
      </p>
      {storedDifferently.length > 0 && (
        <div className="cms-note">
          <p>Your CMS saved these differently from the preview:</p>
          <ul>
            {storedDifferently.map((change) => (
              <li key={`${change.pageUrl} ${change.key}`}>
                <strong>{change.label}</strong> on {change.pageUrl}: {change.after || "left empty"}
              </li>
            ))}
          </ul>
        </div>
      )}
      {live && application.verify && (
        <p className="cms-note">
          Live check: {application.verify.results.filter((item) => item.ok).length} of{" "}
          {application.verify.results.length}{" "}
          {forCount(application.verify.results.length, "field shows", "fields show")} on the live page.
          {!application.verify.ok && " Caching can delay this. Check again in a few minutes."}
        </p>
      )}
      {live && rerunFailed && (
        <div className="cms-rerun-failed">
          <p className="cms-note" role="status">
            The re-audit didn&rsquo;t finish, so it can&rsquo;t confirm these fixes yet.
          </p>
          {onRerun && (
            <button
              className="app-button-secondary"
              onClick={() => {
                setError("");
                onRerun();
              }}
              type="button"
            >
              Run the check again
            </button>
          )}
        </div>
      )}
      {live && application.rerun && !rerunFailed && (
        <p className="cms-note">
          Re-audit:{" "}
          {application.rerun.servedError ? (
            <>
              not scored. It got an error page instead of the site ({application.rerun.servedError.title}), so it
              can&rsquo;t confirm these fixes. Rerun it once the site loads.
            </>
          ) : rerunStatus === "completed" ? (
            <>
              {fixed} of {application.rerun.issues.length}{" "}
              {application.rerun.issues.length === 1 ? "problem" : "problems"} fixed
            </>
          ) : (
            RERUN_WAITING[rerunStatus]
          )}
          {application.rerun.reportId && (
            <>
              {" "}
              <Link to={`/beta/reports/${encodeURIComponent(application.rerun.reportId)}`}>Open the new report</Link>
            </>
          )}
        </p>
      )}
      {application.error && <p className="cms-note">{application.error}</p>}
      {application.result?.publishHeld && (
        <p className="cms-note" role="status">
          {application.result.publishHeld}
        </p>
      )}
      {error && (
        <p className="cms-note cms-error" role="alert">
          {error}
        </p>
      )}
      {application.status === "applied" && (
        <div className="cms-actions">
          <BusyButton
            className="app-button-secondary"
            disabled={act.isPending}
            onClick={() => act.mutate("verify")}
            type="button"
          >
            Check it worked
          </BusyButton>
          <BusyButton className="app-button-secondary" disabled={undoing} onClick={undo} type="button">
            Undo
          </BusyButton>
        </div>
      )}
      {(application.status === "partially_rolled_back" || application.status === "partially_applied") && (
        <BusyButton className="app-button-secondary" disabled={undoing} onClick={undo} type="button">
          {application.status === "partially_applied" ? "Undo what was applied" : "Try undo again"}
        </BusyButton>
      )}
      {limits.length > 0 && (application.status === "applied" || application.status.startsWith("partially")) && (
        <div>
          <UndoLimits limits={limits} />
          <div className="cms-actions">
            <BusyButton
              className="app-button-secondary"
              disabled={act.isPending}
              onClick={() => {
                undoCheck.reset();
                act.mutate("rollback");
              }}
              type="button"
            >
              Undo what can be undone
            </BusyButton>
            <button className="app-button-secondary" onClick={() => undoCheck.reset()} type="button">
              Keep the changes
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** @param {{ notice: { tone: string, text: string } }} props the line saying how the CMS connect went, focused once it
 *   has drawn so focus lands on it with the whole panel already in place */
function ReturnNote({ notice }) {
  const line = useRef(/** @type {HTMLParagraphElement | null} */ (null));
  useFocusRequest(notice, () => focusInPlace(line.current, { block: "start" }));
  return (
    <p className={`cms-note ${notice.tone === "error" ? "cms-error" : ""}`} ref={line} role="status" tabIndex={-1}>
      {notice.text}
    </p>
  );
}

/** @param {{ provider: string, label: string, busy: boolean, onDisconnect: () => void }} props the line naming the
 *   connected CMS, with a Disconnect that asks first */
function ConnectedLine({ provider, label, busy, onDisconnect }) {
  return (
    <p ref={handOnFocus} className="cms-connected-line">
      <span>
        Connected to {PROVIDERS[provider]}: <strong>{label}</strong>
      </span>{" "}
      <ConfirmButton
        className="app-button-secondary"
        confirmLabel={`Disconnect ${PROVIDERS[provider]}`}
        disabled={busy}
        label={busy ? "Disconnecting…" : "Disconnect"}
        onConfirm={onDisconnect}
      />
    </p>
  );
}

/** @param {{ reportId: string, agentFiles: object, onRerun?: () => void }} props onRerun starts the report's own
 * rerun, the same as its Check again button */
export default function CmsFixPanel({ reportId, agentFiles, onRerun }) {
  const queryClient = useQueryClient();
  const [notice, setNotice] = useState(returnMessage);
  useClearedReturn();
  const [disconnected, setDisconnected] = useState(0);
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [appliedId, setAppliedId] = useState("");
  const [backToPreview, setBackToPreview] = useState(0);
  const previewButton = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const previewStart = useFocusResult(preview, previewButton);
  useFocusRequest(backToPreview, () => previewButton.current?.focus());
  useSuspenseQuery({
    queryKey: ["report", reportId, "cms-panel-parts"],
    queryFn: () => loadPanelParts(queryClient, reportId),
    staleTime: Infinity
  });
  const { data } = useQuery({
    queryKey: queryKeys.cmsFixes(reportId),
    queryFn: () => loadCmsFixes(reportId),
    enabled: Boolean(reportId)
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.cmsFixes(reportId) });
  const connection = data?.connections?.[0];
  const loadPreview = useMutation({
    mutationFn: () => cmsFixAction(reportId, "preview", { connectionId: connection.id }),
    onSuccess: (result) => {
      setError("");
      setPreview(result);
    },
    onError: (caught) => setError(caught.message)
  });
  const disconnect = useMutation({
    mutationFn: (/** @type {{ id: string, provider: string }} */ { id }) => disconnectCms(id),
    onSuccess: (_result, { id, provider }) => {
      queryClient.setQueryData(
        queryKeys.cmsFixes(reportId),
        (/** @type {{ connections?: { id: string }[] } | undefined} */ current) =>
          current && { ...current, connections: (current.connections || []).filter((item) => item.id !== id) }
      );
      setNotice(null);
      setDisconnected((count) => count + 1);
      toast(`${PROVIDERS[provider] || "Your CMS"} disconnected.`);
      queryClient.removeQueries({ queryKey: [...queryKeys.cmsFixes(reportId), "wordpress-site", id] });
      queryClient.invalidateQueries({ queryKey: queryKeys.cmsFixes(reportId), exact: true });
    },
    onError: (caught) => setError(caught.message)
  });
  if (!data?.unlocked) return null;
  const noticeNote = notice && <ReturnNote notice={notice} />;
  return (
    <section className="cms-fix-panel" aria-label="Apply fixes in your CMS">
      <div className="cms-heading">
        <p className="beta-eyebrow">One-click fixes</p>
        <h2>Apply the fixes in your CMS</h2>
        <p>
          Preview every change, edit it if you like, then apply. Each change can be undone, and we check the live page
          and re-audit to prove it worked.
        </p>
      </div>
      {!connection && notice?.tone === "error" && noticeNote}
      {!connection && (
        <ConnectForm
          focusRequest={disconnected}
          platform={data.platform}
          providers={data.providers}
          reportId={reportId}
          siteHost={data.siteHost}
        />
      )}
      <AiFixesPanel reportId={reportId} />
      <MetaTemplates connectionId={connection?.id || ""} reportId={reportId} />
      {connection && (
        <div className="cms-connected">
          <ConnectedLine
            busy={disconnect.isPending}
            label={connection.accountLabel || connection.siteHost}
            onDisconnect={() => disconnect.mutate({ id: connection.id, provider: connection.provider })}
            provider={connection.provider}
          />
          {connection.pluginVersion !== undefined && (
            <p className="cms-site-meta">
              SEO Fix Kit Connector {connection.pluginVersion || "(an older version)"}
              {connection.pluginUpdate ? (
                <>
                  {" "}
                  · <a href="/downloads/seo-fix-kit-connector.zip">Update to {connection.pluginUpdate}</a>.{" "}
                  <span>Older versions can print a second description or canonical next to some SEO plugins.</span>
                </>
              ) : (
                " · up to date"
              )}
            </p>
          )}
          <AutopilotSettings connectionId={connection.id} reportId={reportId} />
          <UninstallCheck connectionId={connection.id} onReverted={refresh} />
          {data.indexNow && (
            <p className="cms-site-meta">
              {data.indexNow.live
                ? "IndexNow is on. Every change you apply is announced to Bing, Yandex, Seznam and Naver straight away."
                : data.indexNow.state === "mismatch"
                  ? "Your IndexNow key file doesn’t match. The fix below replaces it, so applied changes reach Bing, Yandex, Seznam and Naver straight away."
                  : "Add the IndexNow key file below and every change you apply is announced to Bing, Yandex, Seznam and Naver straight away."}
            </p>
          )}
          {noticeNote}
          {!preview && (
            <BusyButton
              className="app-button"
              disabled={loadPreview.isPending}
              onClick={() => loadPreview.mutate()}
              ref={previewButton}
              type="button"
            >
              {loadPreview.isPending ? (
                "Reading your CMS…"
              ) : (
                <>
                  Preview {data.candidateCount} fix{data.candidateCount === 1 ? "" : "es"}
                </>
              )}
            </BusyButton>
          )}
          {error && (
            <p className="cms-note cms-error" role="alert">
              {error}
            </p>
          )}
          {preview && (
            <Preview
              connection={connection}
              onApplied={(result) => {
                const application = result?.application;
                if (application?.id) {
                  queryClient.setQueryData(
                    queryKeys.cmsFixes(reportId),
                    (/** @type {{ applications?: any[] } | undefined} */ current) =>
                      current
                        ? {
                            ...current,
                            applications: [
                              application,
                              ...(current.applications || []).filter((item) => item.id !== application.id)
                            ]
                          }
                        : current
                  );
                  setAppliedId(application.id);
                } else setBackToPreview((count) => count + 1);
                setPreview(null);
                refreshRepairWork(queryClient, reportId);
              }}
              onLeftChanged={refresh}
              preview={preview}
              reportId={reportId}
              startRef={previewStart}
            />
          )}
        </div>
      )}
      {connection?.provider === "wordpress" && <WordPressSiteTools connectionId={connection.id} reportId={reportId} />}
      {["squarespace", "wix", "framer"].includes(data.platform) && (
        <GuidedSteps candidates={data.candidates} platform={data.platform} />
      )}
      <EdgeFixes agentFiles={agentFiles} candidates={data.candidates} siteHost={data.siteHost} />
      {data.applications?.length > 0 && (
        <ul className="cms-applications">
          {data.applications.map((application) => (
            <Application
              application={application}
              focusOnArrival={application.id === appliedId}
              key={application.id}
              onChange={refresh}
              onRerun={onRerun}
              reportId={reportId}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
