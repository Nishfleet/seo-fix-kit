import { parseJson } from "./text.js";

/** @param {string} language */
export const overlayKey = (language) => `ui-translations/${language}.json`;

/** @param {Partial<Env>} env @param {string} language @returns {Promise<Record<string, string>>} */
export async function readOverlay(env, language) {
  const object = await env.REPORTS?.get(overlayKey(language));
  return object ? parseJson(await object.text(), {}) : {};
}

/** @param {Partial<Env>} env @param {string} language @returns {Promise<Record<string, string>>} */
export async function readStatic(env, language) {
  if (!env.ASSETS) return {};
  const response = await env.ASSETS.fetch(new Request(`https://seofixkit.com/i18n/${language}.json`)).catch(() => null);
  return response?.ok ? await response.json().catch(() => ({})) : {};
}
