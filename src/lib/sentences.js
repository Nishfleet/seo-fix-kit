/** @param {Array<string | false | null | undefined>} parts */
export function sentences(parts) {
  /** @type {string[]} */
  const kept = [];
  for (const part of parts) if (typeof part === "string" && part.trim()) kept.push(part);
  return kept.flatMap((part, index) => (index ? [" ", part] : [part]));
}
