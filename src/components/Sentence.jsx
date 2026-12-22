import { createElement, Fragment, useSyncExternalStore } from "react";
import { sentenceParts, translateText } from "../../shared/ui-language.js";
import { onUiDictionary, uiDictionary } from "../lib/ui-language.js";

const noDictionary = () => null;

export default function Sentence({ as = "span", text, values = [], ...rest }) {
  const dictionary = useSyncExternalStore(onUiDictionary, uiDictionary, noDictionary);
  const parts = sentenceParts(text, dictionary).map((part, index) => {
    if (index % 2 === 0) return part ? <Fragment key={index}>{part}</Fragment> : null;
    const value = values[Number(part)];
    return <Fragment key={index}>{typeof value === "string" ? translateText(value, dictionary) : value}</Fragment>;
  });
  return createElement(as, { ...rest, "data-whole": "" }, parts);
}
