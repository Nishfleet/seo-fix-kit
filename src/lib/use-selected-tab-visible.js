import { useEffect, useRef } from "react";
import { useNewLook } from "./new-look.js";

const FADE = 40;

export function scrollTabIntoStrip(list) {
  const tab = list?.querySelector('[aria-selected="true"]');
  if (!tab || list.scrollWidth <= list.clientWidth) return;
  const box = list.getBoundingClientRect();
  const edge = tab.getBoundingClientRect();
  if (edge.right > box.right - FADE) list.scrollLeft += edge.right - box.right + FADE;
  else if (edge.left < box.left) list.scrollLeft -= box.left - edge.left;
}

export function useSelectedTabVisible(tab) {
  const ref = useRef(null);
  const newLook = useNewLook();
  useEffect(() => {
    if (newLook) scrollTabIntoStrip(ref.current);
  }, [tab, newLook]);
  return ref;
}
