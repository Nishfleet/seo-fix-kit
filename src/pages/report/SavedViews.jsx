import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { cleanFilters, filtersAreDefault } from "../../../shared/saved-views.js";
import { queryKeys } from "../../lib/queries.js";
import { createSavedView, deleteSavedView, fetchSavedViews } from "../../lib/requests.js";
import { toast } from "../../lib/toast.js";
import { useFocusRequest } from "../../lib/use-focus-result.js";

const sameFilters = (scope, a, b) => JSON.stringify(cleanFilters(scope, a)) === JSON.stringify(cleanFilters(scope, b));

export function SavedViews({ scope, filters, onApply }) {
  const queryClient = useQueryClient();
  const id = useId();
  const views = useQuery({ queryKey: queryKeys.savedViews, queryFn: fetchSavedViews });
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  const nameRef = useRef(null);
  const deleting = useRef(null);
  const drafting = Boolean(draft);
  useFocusRequest(drafting, () => nameRef.current?.focus());
  const list = (views.data?.views || []).filter((view) => view.scope === scope);
  const active = list.find((view) => sameFilters(scope, view.filters, filters)) || null;
  const store = (data) => queryClient.setQueryData(queryKeys.savedViews, data);

  const save = useMutation({
    mutationFn: () => createSavedView({ scope, name: draft.name, shared: draft.shared, filters }),
    onSuccess: (data) => {
      store(data);
      toast(`Saved view “${draft.name.trim()}”`);
      setDraft(null);
      setError("");
    },
    onError: (failure) => setError(failure.message)
  });
  const remove = useMutation({
    mutationFn: (viewId) => deleteSavedView(viewId),
    onSuccess: (data) => {
      store(data);
      setError("");
      const view = deleting.current;
      if (!view) return;
      toast(`Deleted view “${view.name}”`, {
        undo: () =>
          createSavedView({ scope, name: view.name, shared: Boolean(view.shared), filters: view.filters || {} })
            .then(store)
            .catch((failure) =>
              toast(failure.message || "The view didn’t come back. Save it again.", { tone: "error" })
            )
      });
    },
    onError: (failure) => setError(failure.message)
  });

  const mine = list.filter((view) => view.mine && !view.shared);
  const team = list.filter((view) => view.shared);
  const canSave = !filtersAreDefault(scope, filters) && !active;

  return (
    <div className="saved-views">
      {list.length > 0 && (
        <label>
          <span className="visually-hidden">Saved views</span>
          <select
            onChange={(event) => {
              const view = list.find((item) => item.id === event.target.value);
              onApply(view ? cleanFilters(scope, view.filters) : cleanFilters(scope, {}));
            }}
            value={active?.id || ""}
          >
            <option value="">{active ? "All problems" : "Saved views"}</option>
            {mine.length > 0 && (
              <optgroup label="Yours">
                {mine.map((view) => (
                  <option key={view.id} value={view.id}>
                    {view.name}
                  </option>
                ))}
              </optgroup>
            )}
            {team.length > 0 && (
              <optgroup label="Shared with the team">
                {team.map((view) => (
                  <option key={view.id} value={view.id}>
                    {view.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      )}
      {active && (
        <button
          className="text-button"
          disabled={remove.isPending}
          onClick={() => {
            deleting.current = active;
            remove.mutate(active.id);
          }}
          type="button"
        >
          Delete view
        </button>
      )}
      {canSave && !draft && (
        <button className="app-button-secondary" onClick={() => setDraft({ name: "", shared: false })} type="button">
          Save view
        </button>
      )}
      {draft && (
        <form
          aria-label="Save this view"
          className="saved-views-form"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate();
          }}
        >
          <label htmlFor={`${id}-name`} className="visually-hidden">
            View name
          </label>
          <input
            id={`${id}-name`}
            maxLength={60}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            onKeyDown={(event) => event.key === "Escape" && setDraft(null)}
            placeholder="Name this view"
            ref={nameRef}
            required
            value={draft.name}
          />
          <label className="saved-views-share">
            <input
              checked={draft.shared}
              onChange={(event) => setDraft({ ...draft, shared: event.target.checked })}
              type="checkbox"
            />
            Share with the team
          </label>
          <button className="app-button" disabled={save.isPending} type="submit">
            Save
          </button>
          <button className="text-button" onClick={() => setDraft(null)} type="button">
            Cancel
          </button>
        </form>
      )}
      {error && (
        <p className="saved-views-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
