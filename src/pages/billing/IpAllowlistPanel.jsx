import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import StatusMessage from "../../StatusMessage.jsx";
import { LoadError, SkeletonRows } from "../../components/AppStates.jsx";
import { ipAllowed, normalizeAllowlist } from "../../../shared/ip-allowlist.js";
import { queryKeys } from "../../lib/queries.js";
import { fetchIpAllowlist, saveIpAllowlist } from "../../lib/requests.js";
import { busyControl } from "../../lib/busy-control.js";
import { BusyButton } from "../../components/BusyButton.jsx";

const lines = (text) =>
  text
    .split(/[\n,]/)
    .map((line) => line.trim())
    .filter(Boolean);

export default function IpAllowlistPanel() {
  const queryClient = useQueryClient();
  const allowlist = useQuery({ queryKey: queryKeys.ipAllowlist, queryFn: fetchIpAllowlist });
  const [draft, setDraft] = useState(/** @type {string | null} */ (null));
  const [lockout, setLockout] = useState("");
  const [notice, setNotice] = useState({ tone: "", text: "" });
  const saved = allowlist.data?.cidrs || [];
  const text = draft ?? saved.join("\n");
  const currentIp = allowlist.data?.currentIp || "";
  const { cidrs, errors } = normalizeAllowlist(text);
  const showAddMine = Boolean(currentIp) && cidrs.length > 0 && !ipAllowed(currentIp, cidrs);

  const save = useMutation({
    mutationFn: (/** @type {boolean} */ confirmLockout) => saveIpAllowlist(lines(text), confirmLockout),
    onSuccess: (payload) => {
      queryClient.setQueryData(queryKeys.ipAllowlist, payload);
      queryClient.invalidateQueries({ queryKey: queryKeys.accountSecurity });
      setDraft(null);
      setLockout("");
      if (!payload.currentAllowed) return window.location.assign("/beta");
      return setNotice({
        tone: "success",
        text: payload.cidrs.length
          ? `Saved. Sign-ins and API keys now only work from ${payload.cidrs.length === 1 ? "this range" : `these ${payload.cidrs.length} ranges`}.`
          : "Saved. Any network can be used again."
      });
    },
    onError: (error) => {
      if (error?.payload?.code === "IP_LOCKOUT") return setLockout(error.message);
      return setNotice({ tone: "error", text: error.message });
    }
  });

  if (allowlist.isPending) return <SkeletonRows rows={1} label="Loading allowed networks" />;
  if (allowlist.isError) return <LoadError error={allowlist.error} onRetry={() => allowlist.refetch()} />;

  const dirty = draft !== null && draft.trim() !== saved.join("\n");
  const addMine = () => {
    setDraft([...lines(text), currentIp].join("\n"));
    setLockout("");
  };

  return (
    <div className="ip-allowlist">
      <label htmlFor="ip-allowlist">Allowed IP addresses or ranges (one per line)</label>
      <textarea
        aria-describedby="ip-allowlist-note"
        id="ip-allowlist"
        onChange={(event) => {
          setDraft(event.target.value);
          setLockout("");
          setNotice({ tone: "", text: "" });
        }}
        placeholder={"203.0.113.0/24\n2001:db8::/32"}
        rows={4}
        spellCheck={false}
        value={text}
        {...busyControl(save.isPending)}
      />
      <p className="field-note" id="ip-allowlist-note">
        Leave empty to allow any network. The list covers you, every teammate and every API key in this workspace.
        {currentIp ? <> You're connecting from {currentIp}.</> : ""}
        {showAddMine && (
          <>
            {" "}
            <BusyButton className="text-button" disabled={save.isPending} onClick={addMine} type="button">
              Add my address
            </BusyButton>
          </>
        )}
      </p>
      {errors.length > 0 && <StatusMessage tone="error">{errors.join(" ")}</StatusMessage>}
      {lockout ? (
        <div className="ip-allowlist-lockout" role="alert">
          <StatusMessage tone="error">{lockout}</StatusMessage>
          <div className="app-card-actions">
            {currentIp && (
              <button className="app-button-secondary" onClick={addMine} type="button">
                Add {currentIp} and keep editing
              </button>
            )}
            <BusyButton
              className="text-button danger-text"
              disabled={save.isPending}
              onClick={() => save.mutate(true)}
              type="button"
            >
              Save anyway and lock this device out
            </BusyButton>
          </div>
        </div>
      ) : (
        <div className="app-card-actions">
          <BusyButton
            className="app-button-secondary"
            disabled={!dirty || errors.length > 0 || save.isPending}
            onClick={() => save.mutate(false)}
            type="button"
          >
            {save.isPending ? "Saving…" : "Save allowed networks"}
          </BusyButton>
        </div>
      )}
      {notice.text && <StatusMessage tone={notice.tone}>{notice.text}</StatusMessage>}
    </div>
  );
}
