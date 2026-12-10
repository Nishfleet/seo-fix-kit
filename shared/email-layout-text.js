export const SUPPORT_EMAIL = "support@seofixkit.com";

const same = (/** @type {string} */ text) => text;

/** @param {(text: string) => string} [t] */
export const emailPasteLinkLine = (t = same) => t("Or paste this link into your browser:");

/** @param {(text: string) => string} [t] */
export const emailHelpLine = (t = same) => t(`For help, email ${SUPPORT_EMAIL}.`);
