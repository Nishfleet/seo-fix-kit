import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../../api.js";
import StatusMessage from "../../StatusMessage.jsx";
import { SettingsHint } from "./SettingsHint.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { useNewLook } from "../../lib/new-look.js";

const KEY = ["search-term-sharing"];
const PATH = "/api/account/search-term-sharing";

/** @param {{ asRow?: boolean }} props */
export default function SearchTermSharingCard({ asRow = false }) {
  const newLook = useNewLook() && asRow;
  const queryClient = useQueryClient();
  const setting = useQuery({
    queryKey: KEY,
    queryFn: () => apiFetch(PATH, { fallbackError: "This setting didn’t load. Try again." })
  });
  const save = useMutation({
    mutationFn: (/** @type {boolean} */ on) =>
      apiFetch(PATH, { method: "POST", body: { on }, fallbackError: "That didn’t save. Try again." }),
    onSuccess: (payload) => queryClient.setQueryData(KEY, payload)
  });
  if (newLook) {
    const on = save.isPending ? Boolean(save.variables) : Boolean(setting.data?.on);
    return (
      <>
        {setting.isPending ? (
          <SkeletonRows rows={1} label="Loading search term sharing" />
        ) : setting.isError ? (
          <LoadError message={setting.error?.message} onRetry={() => setting.refetch()} />
        ) : (
          <div className="email-updates-row">
            <div>
              <div className="settings-title-row">
                <h3 id="term-sharing-title">Share search terms anonymously</h3>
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
            <button
              aria-checked={on}
              aria-labelledby="term-sharing-title"
              className={`app-switch${on ? " on" : ""}`}
              disabled={save.isPending}
              onClick={() => save.mutate(!on)}
              role="switch"
              type="button"
            >
              <span aria-hidden="true" />
            </button>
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
        <LoadError message={setting.error?.message} onRetry={() => setting.refetch()} />
      ) : (
        <>
          <label className="app-checkbox">
            <input
              checked={Boolean(setting.data.on)}
              disabled={save.isPending}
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
