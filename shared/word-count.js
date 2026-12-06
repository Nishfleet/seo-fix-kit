const UNSPACED_SCRIPT = /[฀-๿຀-໿က-႟ក-៿぀-ヿ㐀-䶿一-鿿豈-﫿]/;
const WIDE_CHARACTER = /[ᄀ-ᅟ⺀-〾ぁ-㏿㐀-䶿一-鿿ꀀ-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]/;

export function countWords(text = "") {
  const value = String(text || "");
  if (!value.trim()) return 0;
  if (UNSPACED_SCRIPT.test(value) && typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    let count = 0;
    for (const segment of new Intl.Segmenter(undefined, { granularity: "word" }).segment(value))
      if (segment.isWordLike) count += 1;
    return count;
  }
  return value.split(/\s+/).filter(Boolean).length;
}

export function displayWidth(text = "") {
  let width = 0;
  for (const character of String(text || "")) width += WIDE_CHARACTER.test(character) ? 2 : 1;
  return width;
}

export const hasWideCharacters = (text = "") => WIDE_CHARACTER.test(String(text || ""));
