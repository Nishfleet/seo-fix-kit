import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });

const AGENT_DOCS = [
  "AGENTS.md",
  "CLAUDE.md",
  "MEMORY.md",
  "ERRORS.md",
  ...git("ls-files", ".claude/**/*.md").split("\n").filter(Boolean)
];

const REPO_ROOTS =
  /^(src|worker|shared|server|test|e2e|docs|migrations|integrations|extension|plugins|public|\.claude|\.github)\//;
const ROOT_FILE = /^[A-Za-z][\w.-]*\.md$/;

const tokensOf = (text) => [...text.matchAll(/`([^`\n]+)`/g)].map((match) => match[1].trim());

function pathExists(token, doc) {
  const path = token.replace(/\/$/, "");
  if (ROOT_FILE.test(path) && existsSync(join(dirname(doc), path))) return true;
  if (!/[*?]/.test(path)) return existsSync(path);
  return git("ls-files", "--", path).trim() !== "";
}

const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;

test("CLAUDE.md loads AGENTS.md, so Claude Code agents read the same rules as every other agent", () => {
  assert.match(readFileSync("CLAUDE.md", "utf8"), /^@AGENTS\.md$/m);
});

for (const doc of AGENT_DOCS) {
  const text = readFileSync(doc, "utf8");
  const tokens = tokensOf(text);

  test(`${doc}: every repo path it names exists`, () => {
    const missing = tokens
      .filter((token) => !/[\s<>$]/.test(token))
      .filter((token) => REPO_ROOTS.test(token) || ROOT_FILE.test(token))
      .filter((token) => !pathExists(token, doc));
    assert.deepEqual(missing, [], `${doc} names paths that no longer exist`);
  });

  test(`${doc}: every npm script it names exists in package.json`, () => {
    const named = [...text.matchAll(/npm run ([\w:-]+)/g)].map((match) => match[1]);
    assert.deepEqual(
      named.filter((name) => !(name in scripts)),
      [],
      `${doc} names npm scripts that package.json does not define`
    );
  });

  test(`${doc}: every slash command it tells agents to run is a skill in this repo`, () => {
    const commands = [...text.matchAll(/\b[Rr]un `\/([a-z][\w-]+)`/g)].map((match) => match[1]);
    assert.deepEqual(
      commands.filter((name) => !existsSync(`.claude/skills/${name}/SKILL.md`)),
      [],
      `${doc} tells agents to run slash commands that do not exist here`
    );
  });
}
