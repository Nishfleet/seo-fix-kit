import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { SettingsHint } from "./SettingsHint.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { useNewLook } from "../../lib/new-look.js";
import { SEARCH_TERM_SHARING_PATH, searchTermSharingQuery } from "../../lib/settings-tab-queries.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { busyControl } from "../../lib/busy-control.js";

const KEY = searchTermSharingQuery.queryKey;
const PATH = SEARCH_TERM_SHARING_PATH;

/** @param {{ asRow?: boolean, ghost?: boolean }} props `ghost` draws the row as its own loading shape */
export default function SearchTermSharingCard({ asRow = false, ghost = false }) {
  const newLook = useNewLook() && asRow;
  const queryClient = useQueryClient();
  const setting = useQuery(searchTermSharingQuery);
  const save = useMutation({
    mutationFn: (/** @type {boolean} */ on) =>
      apiFetch(PATH, { method: "POST", body: { on }, fallbackError: "That didn’t save. Try again." }),
    onSuccess: (payload) => queryClient.setQueryData(KEY, payload)
  });
  if (newLook) {
    const on = save.isPending ? Boolean(save.variables) : Boolean(setting.data?.on);
    return (
      <>
        {setting.isPending && !ghost ? (
          <SkeletonRows rows={1} label="Loading search term sharing" />
        ) : setting.isError && !ghost ? (
          <LoadError error={setting.error} onRetry={() => setting.refetch()} />
        ) : (
          <div className="email-updates-row">
            <div>
              <div className="settings-title-row">
                <h3 id={ghost ? undefined : "term-sharing-title"}>Share search terms anonymously</h3>
                <SettingsHint label="What we share">
                  We store only the query and its impressions and clicks, never your site or email. A query shows up
                  only once 3 different sites report it, and branded queries, numbers, emails and links are left out.
                  Turning this off removes everything you shared.
                </SettingsHint>
              </div>
              <p className="app-card-subtle">
                Add your sites’ search terms to the shared keyword library, without your site or email.
              </p>
            </div>
            <BusyButton
              aria-checked={on}
              aria-labelledby={ghost ? undefined : "term-sharing-title"}
              className={`app-switch${on ? " on" : ""}`}
              disabled={save.isPending}
              onClick={() => save.mutate(!on)}
              role="switch"
              type="button"
            >
              <span aria-hidden="true" />
            </BusyButton>
          </div>
        )}
        {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
      </>
    );
  }
  return (
    <section className="app-card" aria-labelledby="term-sharing-title">
      <div className="app-card-head">
        <div>
          <div className="settings-title-row">
            <h2 id="term-sharing-title">Share search terms anonymously</h2>
            <SettingsHint label="What we share">
              We store only the query and its impressions and clicks, never your site or email. A query shows up only
              once 3 different sites report it, and branded queries, numbers, emails and links are left out. Turning
              this off removes everything you shared.
            </SettingsHint>
          </div>
          <p className="app-card-subtle">Add your sites’ search terms to the shared keyword library.</p>
        </div>
      </div>
      {setting.isPending ? (
        <SkeletonRows rows={1} label="Loading search term sharing" />
      ) : setting.isError ? (
        <LoadError error={setting.error} onRetry={() => setting.refetch()} />
      ) : (
        <>
          <label className="app-checkbox">
            <input
              checked={Boolean(setting.data.on)}
              {...busyControl(save.isPending)}
              onChange={(event) => save.mutate(event.target.checked)}
              type="checkbox"
            />{" "}
            Share my sites’ search terms anonymously
          </label>
          {save.isError && <StatusMessage tone="error">{save.error.message}</StatusMessage>}
        </>
      )}
    </section>
  );
}
