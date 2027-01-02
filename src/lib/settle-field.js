/** @description Settles a field once the request that carried its value is answered: it takes the next value only while
 * it still holds what was sent, so anything typed or picked since stays.
 * @param {(update: (current: any) => any) => void} set the field's state setter
 * @param {unknown} sent the value the field held when the request left
 * @param {unknown} next what the answer would put there */
export const settleField = (set, sent, next) => set((current) => (current === sent ? next : current));

/** @description The same for a field of prose or a list: what was sent leaves it, and what was typed after it stays.
 * @param {(update: (current: string) => string) => void} set
 * @param {string} sent */
export const settleText = (set, sent) =>
  set((current) => (current.startsWith(sent) ? current.slice(sent.length).trimStart() : current));

/** @description The same for a form held in one object, field by field.
 * @param {(update: (current: any) => any) => void} set
 * @param {Record<string, unknown>} sent the object as it was when the request left
 * @param {Record<string, unknown>} next the fields the answer would change */
export const settleForm = (set, sent, next) =>
  set((current) => ({
    ...current,
    ...Object.fromEntries(Object.entries(next).filter(([key]) => current[key] === sent[key]))
  }));
