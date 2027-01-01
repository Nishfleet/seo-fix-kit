import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { cleanFilters, filtersAreDefault } from "../../../shared/saved-views.js";
import { queryKeys } from "../../lib/queries.js";
import { createSavedView, deleteSavedView, fetchSavedViews } from "../../lib/requests.js";
import { toast } from "../../lib/toast.js";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { useInPlaceForm } from "../../lib/use-in-place-form.js";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";
import { focusIfLost, handOnFocus } from "../../lib/focus-revealed.js";

const sameFilters = (scope, a, b) => JSON.stringify(cleanFilters(scope, a)) === JSON.stringify(cleanFilters(scope, b));

export function SavedViews({ scope, filters, onApply }) {
  const queryClient = useQueryClient();
  const id = useId();
  const views = useQuery({ queryKey: queryKeys.savedViews, queryFn: fetchSavedViews });
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState("");
  const deleting = useRef(null);
  const picker = useRef(/** @type {HTMLSelectElement | null} */ (null));
  const landing = useRef(/** @type {"saved" | "deleted" | null} */ (null));
  const {
    opener,
    openerProps,
    region,
    field: nameRef
  } = useInPlaceForm(Boolean(draft), (open) => {
    if (!open) setDraft(null);
  });
  const checks = useFieldErrors();
  const list = (views.data?.views || []).filter((view) => view.scope === scope);
  const active = list.find((view) => sameFilters(scope, view.filters, filters)) || null;
  const store = (data) => queryClient.setQueryData(queryKeys.savedViews, data);

  const save = useMutation({
    mutationFn: () => createSavedView({ scope, name: draft.name, shared: draft.shared, filters }),
    onSuccess: (data) => {
      landing.current = "saved";
      store(data);
      toast(`Saved view “${draft.name.trim()}”.`);
      setDraft(null);
      setError("");
    },
    onError: (failure) => setError(failure.message)
  });
  const remove = useMutation({
    mutationFn: (viewId) => deleteSavedView(viewId),
    onSuccess: (data) => {
      landing.current = "deleted";
      store(data);
      setError("");
      const view = deleting.current;
      if (!view) return;
      toast(`Deleted view “${view.name}”.`, {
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

  useLayoutEffect(() => {
    const settled = landing.current === "saved" ? active && !draft : landing.current === "deleted" && !active;
    if (!settled) return;
    landing.current = null;
    focusIfLost(picker.current || opener.current);
  });

  const mine = list.filter((view) => view.mine && !view.shared);
  const team = list.filter((view) => view.shared);
  const canSave = !filtersAreDefault(scope, filters) && !active;

  const held = busyControl(save.isPending);
  return (
    <div className="saved-views">
      {list.length > 0 && (
        <label>
          <span className="visually-hidden">Saved views</span>
          <select
            ref={picker}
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
        <BusyButton
          ref={handOnFocus}
          className="text-button"
          disabled={remove.isPending}
          onClick={() => {
            deleting.current = active;
            remove.mutate(active.id);
          }}
          type="button"
        >
          Delete view
        </BusyButton>
      )}
      {canSave && !draft && (
        <button
          {...openerProps}
          className="app-button-secondary"
          onClick={() => {
            checks.clear();
            setDraft({ name: "", shared: false });
          }}
          type="button"
        >
          Save view
        </button>
      )}
      {draft && (
        <form
          {...checks.formProps}
          aria-label="Save this view"
          className="saved-views-form"
          onSubmit={checks.guard((event) => {
            event.preventDefault();
            save.mutate();
          })}
          ref={region}
        >
          <label htmlFor={`${id}-name`} className="visually-hidden">
            View name
          </label>
          <input
            {...checks.fieldProps(`${id}-name`, "View name")}
            maxLength={60}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
            placeholder="Name this view"
            ref={nameRef}
            required
            value={draft.name}
            {...held}
          />
          {checks.errorFor(`${id}-name`)}
          <label className="saved-views-share">
            <input
              checked={draft.shared}
              onChange={(event) => setDraft({ ...draft, shared: event.target.checked })}
              type="checkbox"
              {...held}
            />
            Share with the team
          </label>
          <BusyButton className="app-button" disabled={save.isPending} type="submit">
            Save
          </BusyButton>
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
