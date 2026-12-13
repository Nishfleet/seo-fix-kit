export default function Head({ children }) {
  globalThis.__sfkHead.push(children);
  return null;
}
