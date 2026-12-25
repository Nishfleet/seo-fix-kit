import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

/** @file Type ratchet for code that is not fully typed yet.
 * tsconfig.ratchet.json checks every worker/routes file and everything those files import. A file may keep the
 * type errors written in its baseline file, test/fixtures/type-baseline/<path>.errors, but no more. A file with no
 * baseline file must have none. Each file has its own baseline file, so parallel pull requests only conflict when
 * they change the same source file.
 *
 * node test/support/type-ratchet.mjs                    check (run by npm run typecheck)
 * node test/support/type-ratchet.mjs --lower            rewrite baselines that have fewer errors now; never raises one
 * node test/support/type-ratchet.mjs --raise <file>...  accept the current errors of the named files
 */

const BASELINE_DIR = "test/fixtures/type-baseline";
const PROJECT = "tsconfig.ratchet.json";
const SUFFIX = ".errors";
const MESSAGE_LENGTH = 160;
const RAISE_COMMAND = "npm run -s types:baseline -- --raise";
const LOWER_COMMAND = "npm run -s types:baseline";

/** @param {string} output tsc output with --pretty false
 * @returns {Map<string, string[]>} for each file, its errors as "TSxxxx: message", without positions, cut to 160 characters */
export function parseTscErrors(output) {
  /** @type {Map<string, string[]>} */
  const errors = new Map();
  for (const line of output.split("\n")) {
    const match = line.match(/^(.+?)\(\d+,\d+\): error (TS\d+: .*)$/);
    if (!match) continue;
    const [, file, message] = match;
    errors.set(file, [...(errors.get(file) || []), message.slice(0, MESSAGE_LENGTH)]);
  }
  for (const list of errors.values()) list.sort();
  return errors;
}

/** @param {string} file */
const baselinePath = (file) => join(BASELINE_DIR, `${file}${SUFFIX}`);

/** @param {string} file @returns {string[]} */
function readBaseline(file) {
  const path = baselinePath(file);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8").split("\n").filter(Boolean);
}

/** @param {string} file @param {string[]} errors */
function writeBaseline(file, errors) {
  const path = baselinePath(file);
  if (!errors.length) {
    rmSync(path, { force: true });
    return;
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${errors.join("\n")}\n`);
}

/** @returns {string[]} source paths that have a baseline file */
function baselinedFiles() {
  if (!existsSync(BASELINE_DIR)) return [];
  return readdirSync(BASELINE_DIR, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(SUFFIX))
    .map((entry) => relative(BASELINE_DIR, join(entry.parentPath, entry.name)).slice(0, -SUFFIX.length));
}

/** @param {string[]} current @param {string[]} baseline @returns {string[]} the errors in current beyond baseline */
export function newErrors(current, baseline) {
  /** @type {Map<string, number>} */
  const left = new Map();
  for (const message of baseline) left.set(message, (left.get(message) || 0) + 1);
  return current.filter((message) => {
    const count = left.get(message) || 0;
    if (count) left.set(message, count - 1);
    return !count;
  });
}

/** @param {Map<string, string[]>} errors */
export function compareWithBaseline(errors) {
  const failures = [];
  const lowerable = [];
  for (const [file, current] of errors) {
    const baseline = readBaseline(file);
    if (current.length > baseline.length) {
      failures.push({ file, current, baseline, added: newErrors(current, baseline) });
    } else if (current.length < baseline.length) lowerable.push(file);
  }
  for (const file of baselinedFiles()) if (!errors.has(file)) lowerable.push(file);
  return { failures, lowerable };
}

function runTsc() {
  const result = spawnSync(join("node_modules", ".bin", "tsc"), ["--noEmit", "--pretty", "false", "-p", PROJECT], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024
  });
  if (result.error) throw result.error;
  const output = `${result.stdout}${result.stderr}`;
  if (result.status !== 0 && !/error TS\d+/.test(output)) throw new Error(`tsc failed:\n${output}`);
  return parseTscErrors(output);
}

/** @param {string[]} args
 * @returns {{ mode: "raise" | "lower" | "check", files: string[] }}
 */
export function ratchetMode(args) {
  const raiseAt = args.indexOf("--raise");
  if (raiseAt >= 0) return { mode: "raise", files: args.slice(raiseAt + 1) };
  return { mode: args.includes("--lower") ? "lower" : "check", files: [] };
}

function main() {
  const { mode, files } = ratchetMode(process.argv.slice(2));
  const errors = runTsc();
  const total = [...errors.values()].reduce((sum, list) => sum + list.length, 0);

  if (mode === "raise") {
    if (!files.length) throw new Error(`Name the files to raise: ${RAISE_COMMAND} <file>...`);
    for (const file of files) {
      writeBaseline(file, errors.get(file) || []);
      console.log(`${file}: baseline is now ${(errors.get(file) || []).length} errors.`);
    }
    return;
  }

  const { failures, lowerable } = compareWithBaseline(errors);

  if (mode === "lower") {
    for (const file of lowerable) writeBaseline(file, errors.get(file) || []);
    console.log(`Lowered ${lowerable.length} baselines. ${total} errors remain in files that are not fully typed.`);
    return;
  }

  if (failures.length) {
    for (const { file, current, baseline, added } of failures) {
      console.error(`\n${file}: ${current.length} type errors, baseline allows ${baseline.length}. New:`);
      for (const message of added) console.error(`  ${message}`);
    }
    console.error(
      `\nType ratchet failed in ${failures.length} file${failures.length === 1 ? "" : "s"}. Fix the new errors (npx tsc --noEmit -p ${PROJECT} shows their lines).` +
        `\nOnly if typing another module exposed them, accept them with: ${RAISE_COMMAND} ${failures.map((failure) => failure.file).join(" ")}`
    );
    process.exitCode = 1;
    return;
  }

  console.log(
    `Type ratchet passed: ${total} known errors in ${errors.size} files, none new.` +
      (lowerable.length
        ? ` ${lowerable.length} files have fewer errors than their baseline: ${LOWER_COMMAND} lowers them.`
        : "")
  );
}

if (import.meta.url === `file://${process.argv[1]}`) main();
