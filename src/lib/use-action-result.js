import { useCallback, useId, useState } from "react";
import { toast } from "./toast.js";

/** @typedef {(tone: string, text: string, options?: { undo?: (() => void) | null }) => void} ShowResult */

/** @param {boolean} inToast when true, confirmations and failures both go to the toast, so the answer shows wherever
 * the person has scrolled to and nothing is inserted above what they are working on; each new result replaces the last
 * one from the same place
 * @returns {[string, string, ShowResult]} the inline tone, the inline text, and the function that reports a result */
export function useActionResult(inToast) {
  const [result, setResult] = useState({ tone: "idle", text: "" });
  const topic = useId();
  const show = useCallback(
    /** @type {ShowResult} */ (tone, text, { undo = null } = {}) => {
      if (!inToast) {
        setResult({ tone, text });
        return;
      }
      setResult({ tone: tone === "loading" ? "loading" : "idle", text: "" });
      if (tone !== "loading" && text) toast(text, { undo, topic, tone: tone === "error" ? "error" : "info" });
    },
    [inToast, topic]
  );
  return [result.tone, result.text, show];
}
