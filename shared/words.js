const WORD = /[\p{L}\p{N}](?:(?<=\p{N})[.,](?=\p{N})|[\p{L}\p{M}\p{N}'-]|\u200c|\u200d)*(?<!')/gu;
const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}\p{sc=Lao}\p{sc=Khmer}\p{sc=Myanmar}]/u;

let segmenter;

/** @param {string} run @returns {string[]} */
function segmented(run) {
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "word" });
  return [...segmenter.segment(run)].filter((part) => part.isWordLike).map((part) => part.segment);
}

/** @param {unknown} text @returns {string[]} */
export function words(text) {
  const runs =
    String(text ?? "")
      .normalize("NFC")
      .toLowerCase()
      .replace(/’/g, "'")
      .match(WORD) ?? [];
  return runs.flatMap((run) => (UNSPACED.test(run) ? segmented(run) : [run]));
}
