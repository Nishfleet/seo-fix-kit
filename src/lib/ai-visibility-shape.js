import { storageGet } from "../storage.js";
import { BETA_EMAIL_KEY } from "./constants.js";

export const aiShapeKey = () => `seofixkit_aiv_shape:${storageGet(BETA_EMAIL_KEY) || ""}`;

/** @param {string} remembered what this browser last drew on the AI visibility page
 * @param {unknown} session the signed-in session, once it has arrived
 * @returns {"" | "sites" | "first" | "locked"} the page this account is loading, "" while neither source says */
export function aiShape(remembered, session) {
  const { aiSites, aiIncluded } = /** @type {{ aiSites?: boolean, aiIncluded?: boolean }} */ (session || {});
  if (remembered) return /** @type {"sites" | "first" | "locked"} */ (remembered);
  if (aiIncluded === false) return "locked";
  if (aiSites === undefined) return "";
  return aiSites ? "sites" : "first";
}
