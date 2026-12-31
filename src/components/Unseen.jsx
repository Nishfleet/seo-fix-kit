/** @description Words a loading shape lays out so it wraps as the drawn view does: drawn as a bar, never read. Put them
 * in elements that take the view's own layout rules, under an "nl-unseen" box.
 * @param {{ children: import("react").ReactNode }} props */
export const Unseen = ({ children }) => <span className="nl-unseen-word">{children}</span>;
