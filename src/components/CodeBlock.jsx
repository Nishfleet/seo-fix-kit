import { useState } from "react";
import { copyText } from "../lib/browser.js";
import { newLookOn } from "../lib/new-look.js";
import { forCount } from "../../shared/for-count.js";

const SHORT_LINES = 8;

/** @param {{ code: string, copy?: boolean }} props `copy` false leaves the copying to a button the caller draws */
export function CodeBlock({ code, copy = true }) {
  const newLook = newLookOn();
  const [all, setAll] = useState(false);
  const lines = String(code || "").split("\n");
  const long = newLook && lines.length > SHORT_LINES + 2;
  const shown = long && !all ? lines.slice(0, SHORT_LINES).join("\n") : code;
  return (
    <div className="code-block">
      <div className="code-block-bar">
        <span>Code</span>
        {copy && (
          <button type="button" onClick={() => copyText(code)}>
            Copy code
          </button>
        )}
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre tabIndex={0}>{shown}</pre>
      {long && (
        <button className="code-block-more" onClick={() => setAll((value) => !value)} type="button">
          {all ? "Show less" : forCount(lines.length, "Show all 1 line", `Show all ${lines.length} lines`)}
        </button>
      )}
    </div>
  );
}
