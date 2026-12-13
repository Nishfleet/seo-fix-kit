import { Fragment, createElement } from "react";

const elementFor = (descriptor, index) => {
  if (descriptor.title !== undefined) return createElement("title", { key: index }, descriptor.title);
  if (descriptor.charSet) return createElement("meta", { key: index, charSet: descriptor.charSet });
  if (descriptor.tagName === "link") {
    const { tagName, ...attrs } = descriptor;
    return createElement("link", { key: index, ...attrs });
  }
  if (descriptor["script:ld+json"] !== undefined)
    return createElement("script", {
      key: index,
      type: "application/ld+json",
      dangerouslySetInnerHTML: { __html: JSON.stringify(descriptor["script:ld+json"]) }
    });
  return createElement("meta", { key: index, ...descriptor });
};

export function Meta() {
  return createElement(Fragment, null, ...(globalThis.__sfkMeta || []).map(elementFor));
}

export function Outlet() {
  return globalThis.__sfkOutlet || null;
}

export const Links = () => null;
export const Scripts = () => null;
export const ScrollRestoration = () => null;
export const Link = ({ to, ...props }) => createElement("a", { href: to, ...props });
