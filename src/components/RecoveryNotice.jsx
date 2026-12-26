import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { shortDate } from "../lib/look-date.js";
import { useNewLook } from "../lib/new-look.js";
import { queryKeys } from "../lib/queries.js";
import { cancelAccountRecovery, fetchAccountRecovery } from "../lib/requests.js";
import "./billing-notice.css";
import { BusyButton } from "./BusyButton.jsx";
import { handOnFocus } from "../lib/focus-revealed.js";

/** @description On every app page while someone is recovering this account: the owner sees it, not only in email. */
export function RecoveryNotice() {
  const queryClient = useQueryClient();
  const look = useNewLook();
  const recovery = useQuery({ queryKey: queryKeys.accountRecovery, queryFn: fetchAccountRecovery, staleTime: 300_000 });
  const cancel = useMutation({
    mutationFn: cancelAccountRecovery,
    onSuccess: (data) => queryClient.setQueryData(queryKeys.accountRecovery, data)
  });
  const request = recovery.data?.request;
  if (!request) return null;
  return (
    <div ref={handOnFocus} className="billing-notice" role="alert">
      <p>
        <strong>{request.contactEmail} is recovering this account.</strong> It moves to them on{" "}
        {shortDate(request.readyAt)} and every device is signed out, unless you cancel.
        {cancel.isError ? ` ${cancel.error.message}` : ""}
      </p>
      <BusyButton
        className={look ? "app-button-secondary" : "app-button"}
        disabled={cancel.isPending}
        onClick={() => cancel.mutate()}
        type="button"
      >
        {cancel.isPending ? "Cancelling…" : "Cancel the recovery"}
      </BusyButton>
    </div>
  );
}
