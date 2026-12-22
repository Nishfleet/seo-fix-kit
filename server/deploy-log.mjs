/** @file Prints a cf deploy log with every configuration value hidden, and flags key-like dashboard variables by name. */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ESC = "\\u001b\\[[0-9;]*m";
const SETTING = new RegExp(`^((?:${ESC}|[\\s│|+-])*?[+-]?(?:${ESC}|\\s)*)("?[A-Za-z_][\\w.-]*"?)(${ESC})*:\\s*(.+)$`);
const KEY_LIKE = /(KEY|TOKEN|SECRET|PASSWORD|PASSWD|PRIVATE|CREDENTIAL|AUTH|BEARER|SIGNING|WEBHOOK_SECRET|DSN)/i;
const DIFF_START = /differs from the remote configuration/;
const QUOTED = /"(?:[^"\\]|\\.){4,}"|'(?:[^'\\]|\\.){4,}'/g;

const plain = (text) => text.replace(new RegExp(ESC, "g"), "");

/** @param {string} log @returns {{ text: string, flagged: string[] }} */
export function redactDeployLog(log) {
  const flagged = new Set();
  let inDiff = false;
  let inVars = false;
  const lines = String(log)
    .split("\n")
    .map((line) => {
      const bare = plain(line);
      if (DIFF_START.test(bare)) inDiff = true;
      else if (inDiff && /Aborting the upload operation/.test(bare)) inDiff = false;
      if (!inDiff && !bare.includes("│")) return line.replace(QUOTED, '"<hidden>"');
      if (/\bvars\s*:\s*\{/.test(bare)) inVars = true;
      else if (inVars && /^[\s│|+-]*\}/.test(bare)) inVars = false;
      const found = SETTING.exec(line);
      if (found && !/^\s*[{[]\s*$/.test(plain(found[4]))) {
        const name = plain(found[2]).replace(/"/g, "");
        if (inVars && /^[\s│|]*-/.test(bare) && KEY_LIKE.test(name)) flagged.add(name);
        return `${found[1]}${found[2]}: <hidden>`;
      }
      return line.replace(QUOTED, '"<hidden>"');
    });
  return { text: lines.join("\n"), flagged: [...flagged].sort() };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const { text, flagged } = redactDeployLog(readFileSync(process.argv[2], "utf8"));
  process.stdout.write(`${text}\n`);
  for (const name of flagged)
    console.log(
      `::error title=Key stored as plain text::${name} was set in the Cloudflare dashboard as a plain-text variable. ` +
        "Plain-text variables show up in deploy diffs. Treat its value as exposed: rotate it, then add it again as type Secret."
    );
}
