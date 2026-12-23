import { useSyncExternalStore } from "react";

function subscribe(onChange) {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
}

const online = () => navigator.onLine !== false;

function useOnline() {
  return useSyncExternalStore(subscribe, online, () => true);
}

export function OfflineNotice() {
  const isOnline = useOnline();
  return (
    <div className="offline-notice" role="status" aria-live="polite" hidden={isOnline}>
      {isOnline ? "" : "You’re offline. Changes will send when you reconnect."}
    </div>
  );
}
