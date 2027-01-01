import { useLayoutEffect } from "react";

function publish() {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;top:-200px;width:100px;height:100px;overflow:scroll;visibility:hidden";
  document.body.appendChild(probe);
  document.documentElement.style.setProperty("--scrollbar-lane", `${probe.offsetWidth - probe.clientWidth}px`);
  probe.remove();
}

/** @description Publishes the width a classic scrollbar takes as --scrollbar-lane on the page root, 0px for overlay
 * scrollbars, so a page whose scroll is locked can hold the room the scrollbar had. Zoom changes the width in CSS
 * pixels and fires resize, which measures again. */
export function useScrollbarLane() {
  useLayoutEffect(() => {
    publish();
    window.addEventListener("resize", publish);
    return () => window.removeEventListener("resize", publish);
  }, []);
}
