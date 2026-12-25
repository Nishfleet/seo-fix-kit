/** @type {Record<string, string>} */
const VOWELS = {
  en: "aeiouy",
  de: "aeiouyäöü",
  es: "aeiouáéíóúü",
  fr: "aeiouyàâäéèêëîïôöùûüœæ",
  it: "aeiouàèéìíòóùú",
  nl: "aeiouyëïéèáóú",
  pt: "aeiouáâãàéêíóôõú"
};

/** @param {string} clean */
function englishSyllables(clean) {
  if (clean.length <= 3) return 1;
  const groups = clean
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "")
    .match(/[aeiouy]{1,2}/g);
  return Math.max(groups?.length || 1, 1);
}

/** @param {string} [word] @param {string} [lang] */
export function syllables(word = "", lang = "en") {
  const vowels = VOWELS[lang] || VOWELS.en;
  let clean = String(word)
    .toLowerCase()
    .replace(new RegExp(`[^a-z${vowels}ßçñ]`, "g"), "");
  if (!clean) return 0;
  if (lang === "en") return englishSyllables(clean.replace(/[^a-z]/g, "")) || 1;
  if (lang === "fr" && clean.length > 3) clean = clean.replace(/(?:es|ent|e)$/, "");
  const groups = clean.match(new RegExp(`[${vowels}]+`, "g")) || [];
  return Math.max(groups.length, 1);
}

/** @typedef {ReturnType<typeof textStats>} TextStats */
/** @typedef {{ name: string, score: (stats: TextStats) => number, hardBelow: number, goal: number }} ReadabilityFormula */

/** @param {number} base @param {number} sentenceWeight @param {number} syllableWeight @returns {(stats: TextStats) => number} */
const flesch = (base, sentenceWeight, syllableWeight) => (stats) =>
  base - sentenceWeight * (stats.words / stats.sentences) - syllableWeight * (stats.syllables / stats.words);

/** @type {Readonly<Record<string, ReadabilityFormula>>} */
export const READABILITY = Object.freeze({
  en: { name: "Flesch reading ease", score: flesch(206.835, 1.015, 84.6), hardBelow: 30, goal: 50 },
  de: { name: "Flesch-Amstad", score: flesch(180, 1, 58.5), hardBelow: 30, goal: 50 },
  es: { name: "Fernández Huerta", score: flesch(206.84, 1.02, 60), hardBelow: 30, goal: 55 },
  fr: { name: "Kandel-Moles", score: flesch(207, 1.015, 73.6), hardBelow: 30, goal: 50 },
  it: {
    name: "Gulpease",
    score: (stats) => 89 + (300 * stats.sentences - 10 * stats.letters) / stats.words,
    hardBelow: 40,
    goal: 60
  },
  nl: { name: "Douma", score: flesch(206.835, 0.93, 77), hardBelow: 30, goal: 50 },
  pt: { name: "Flesch adapted for Portuguese (Martins)", score: flesch(248.835, 1.015, 84.6), hardBelow: 30, goal: 50 }
});

/** @param {string} [text] @param {string} [lang] */
export function textStats(text = "", lang = "en") {
  const sentences = String(text)
    .split(/[.!?¡¿…]+(?:\s|$)/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.split(/\s+/).length >= 3);
  const words = sentences.flatMap((sentence) => sentence.split(/\s+/)).filter((word) => /\p{L}/u.test(word));
  return {
    sentences: sentences.length,
    words: words.length,
    syllables: words.reduce((sum, word) => sum + syllables(word, lang), 0),
    letters: words.reduce((sum, word) => sum + (word.match(/\p{L}/gu) || []).length, 0)
  };
}

/** @param {string} [text] @param {string} [lang] */
export function readability(text = "", lang = "en") {
  const formula = READABILITY[lang];
  if (!formula) return null;
  const stats = textStats(text, lang);
  if (stats.sentences < 5 || stats.words < 100) return null;
  return {
    lang,
    formula: formula.name,
    score: Math.round(formula.score(stats)),
    hard: formula.score(stats) < formula.hardBelow
  };
}
