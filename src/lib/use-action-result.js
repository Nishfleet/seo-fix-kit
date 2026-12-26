import { useCallback, useId, useState } from "react";
import { toast } from "./toast.js";

/** @typedef {(tone: string, text: string, options?: { undo?: (() => void) | null }) => void} ShowResult */

/** @param {boolean} inToast when true, confirmations go to the toast and only errors stay inline, so nothing is
 * inserted above the content the person is working on; each new confirmation replaces the last one from the same place
 * @returns {[string, string, ShowResult]} the inline tone, the inline text, and the function that reports a result */
export function useActionResult(inToast) {
  const [result, setResult] = useState({ tone: "idle", text: "" });
  const topic = useId();
  const show = useCallback(
    /** @type {ShowResult} */ (tone, text, { undo = null } = {}) => {
      if (!inToast || tone === "error") {
        setResult({ tone, text });
        return;
      }
      setResult({ tone: tone === "loading" ? "loading" : "idle", text: "" });
      if (tone === "success" && text) toast(text, { undo, topic });
    },
    [inToast, topic]
  );
  return [result.tone, result.text, show];
}
