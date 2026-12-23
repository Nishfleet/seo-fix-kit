const KEEP = new Set(["AI", "SEO", "URL", "API", "Google", "Business", "Profile"]);

/** @param {string} label @returns {string} */
export function sentenceCase(label) {
  if (!label) return label;
  return label
    .split(" ")
    .map((word, index) => {
      if (KEEP.has(word) || /^[A-Z0-9]{2,}$/.test(word)) return word;
      const rest = word.replace(/-[A-Z]/g, (part) => part.toLowerCase());
      return index === 0 ? rest : rest.replace(/^[A-Z]/, (letter) => letter.toLowerCase());
    })
    .join(" ");
}
