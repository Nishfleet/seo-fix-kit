const ASKING = /^(what|why|how|which|where|when|who|is|are|can|could|should|do|does|did|will|would)\b/i;

/** @description Tidies dictated words: one space between words, a capital first letter, and a question mark when
 * it reads as a question.
 * @param {string} spoken
 * @returns {string} */
export function tidySpokenQuestion(spoken) {
  const words = String(spoken || "")
    .replace(/\s+/g, " ")
    .trim();
  if (!words) return "";
  const capital = words[0].toUpperCase() + words.slice(1);
  return ASKING.test(capital) && !/[?.!]$/.test(capital) ? `${capital}?` : capital;
}
