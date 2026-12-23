export const REPEAT_SUBMIT_MS = 300;

export function isRepeatSubmit(previous, now, windowMs = REPEAT_SUBMIT_MS) {
  return typeof previous === "number" && now >= previous && now - previous < windowMs;
}

export function guardRepeatSubmits(root, windowMs = REPEAT_SUBMIT_MS) {
  const last = new WeakMap();
  const onSubmit = (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || form.hasAttribute("data-allow-repeat")) return;
    if (isRepeatSubmit(last.get(form), event.timeStamp, windowMs)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    last.set(form, event.timeStamp);
  };
  root.addEventListener("submit", onSubmit, true);
  return () => root.removeEventListener("submit", onSubmit, true);
}
