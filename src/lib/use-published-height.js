import { useLayoutEffect } from "react";

/** @description Publishes an element's height on the page root as a CSS custom property while the element is
 * mounted, so things fixed to the screen (the toaster) can stay clear of it. A ResizeObserver on the element keeps the
 * value current as it grows or shrinks; unmounting removes the property.
 * @param {{ current: HTMLElement | null }} ref the element to measure
 * @param {string} name the custom property to set, such as --bulk-bar-h */
export function usePublishedHeight(ref, name) {
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const root = document.documentElement;
    const publish = () => root.style.setProperty(name, `${Math.ceil(element.getBoundingClientRect().height)}px`);
    publish();
    const sizes = new ResizeObserver(publish);
    sizes.observe(element);
    return () => {
      sizes.disconnect();
      root.style.removeProperty(name);
    };
  }, [ref, name]);
}
