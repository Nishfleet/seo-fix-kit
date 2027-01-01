const READS_AS_CODE = /[={,]\s*"|"\s*:\s*["{[\d]/;

/** @param {string} text */
export const typographic = (text) => {
  const curled = text.replace(/(\w)'(\w)/g, "$1\u2019$2").replace(/([a-z]s)'(?= [a-z])/g, "$1\u2019");
  return READS_AS_CODE.test(text) ? curled : curled.replace(/(^|[\s(/])"(?=[^\s"])([^"]*[^\s"])"/g, "$1\u201c$2\u201d");
};
