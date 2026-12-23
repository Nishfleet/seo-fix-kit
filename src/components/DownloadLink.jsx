import { useState } from "react";
import { downloadFile } from "../api.js";

/** @param {{ href: string, filename?: string, className?: string, label?: string, children: import("react").ReactNode }} props */
export function DownloadLink({ href, filename, className, children, label = undefined }) {
  const [state, setState] = useState({ busy: false, error: "" });
  return (
    <>
      <a
        aria-busy={state.busy || undefined}
        aria-label={label}
        className={className}
        download={filename || true}
        href={href}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
          event.preventDefault();
          if (state.busy) return;
          setState({ busy: true, error: "" });
          downloadFile(href, filename)
            .then(() => setState({ busy: false, error: "" }))
            .catch((error) =>
              setState({ busy: false, error: error?.message || "The download didn’t start. Try again." })
            );
        }}
      >
        {children}
      </a>
      {state.error && (
        <span className="download-error" role="alert">
          {state.error}
        </span>
      )}
    </>
  );
}
