import { useEffect, useRef } from "react";
import { useNewLook } from "./new-look.js";

export function useSelectedTabVisible(tab) {
  const ref = useRef(null);
  const newLook = useNewLook();
  useEffect(() => {
    if (!newLook) return;
    ref.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [tab, newLook]);
  return ref;
}
