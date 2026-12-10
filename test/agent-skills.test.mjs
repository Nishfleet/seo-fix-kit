import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const toolNames = new Set(
  [...read("worker/routes/mcp.js").matchAll(/(?:registerTool|[a-z]+Tool)\(\s*"([a-z]+_[a-z_]+)"/g)].map(
    (match) => match[1]
  )
);
for (const file of readdirSync(new URL("worker/lib/", root))) {
  for (const match of read(`worker/lib/${file}`).matchAll(/(?:registerTool|[a-z]+Tool)\(\s*"([a-z]+_[a-z_]+)"/g))
    toolNames.add(match[1]);
}

test("every agent skill is listed, named after its folder, mirrored in the plugin and calls only real tools", () => {
  const index = JSON.parse(read("public/.well-known/agent-skills/index.json"));
  const folders = readdirSync(new URL("public/.well-known/agent-skills/", root), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  assert.deepEqual(index.skills.map((skill) => skill.name).sort(), folders);
  assert.ok(toolNames.size > 30);
  for (const name of folders) {
    const skill = read(`public/.well-known/agent-skills/${name}/SKILL.md`);
    assert.match(skill, new RegExp(`^---\\nname: ${name}\\n`));
    assert.equal(read(`plugins/seofixkit/skills/${name}/SKILL.md`), skill, `${name} plugin copy`);
    const tables = skill.split("\n").filter((line) => line.startsWith("| `"));
    for (const line of tables) {
      for (const [, tool] of line.split("|")[1].matchAll(/`([a-z]+_[a-z_]+)`/g)) {
        assert.ok(toolNames.has(tool), `${name} names ${tool}, which isn't an MCP tool`);
      }
    }
  }
  assert.equal(JSON.parse(read("plugins/seofixkit/.mcp.json")).mcpServers.seofixkit.url, "https://seofixkit.com/mcp");
  assert.equal(JSON.parse(read(".claude-plugin/marketplace.json")).plugins[0].source, "./plugins/seofixkit");
});

test("every file an agent skill lists ships in both copies and its templates call only real tools", () => {
  const index = JSON.parse(read("public/.well-known/agent-skills/index.json"));
  for (const { name, files } of index.skills) {
    assert.ok(files.includes("SKILL.md"), `${name} lists SKILL.md`);
    for (const file of files) {
      const body = read(`public/.well-known/agent-skills/${name}/${file}`);
      assert.equal(read(`plugins/seofixkit/skills/${name}/${file}`), body, `${name}/${file} plugin copy`);
      if (file === "SKILL.md") continue;
      assert.doesNotMatch(body, /sfk_live_[a-z0-9]/i, `${name}/${file} holds no key`);
      for (const [, tool] of body.matchAll(/mcp__seofixkit__([a-z]+_[a-z_]+)/g)) {
        assert.ok(toolNames.has(tool), `${name}/${file} names ${tool}, which isn't an MCP tool`);
      }
    }
  }
  const loop = index.skills.find((skill) => skill.name === "seofixkit-seo-loop");
  for (const file of loop.files.filter((path) => path.endsWith(".yml"))) {
    const workflow = read(`public/.well-known/agent-skills/seofixkit-seo-loop/${file}`);
    assert.match(workflow, /schedule:\n\s+- cron: "[0-9*, ]+ [0-9*, ]+ [0-9*, ]+ [0-9*, ]+ [0-9*, ]+"/);
    assert.match(workflow, /secrets\.SEOFIXKIT_API_KEY/);
    assert.doesNotMatch(workflow, /\t/);
  }
  const daily = read("public/.well-known/agent-skills/seofixkit-seo-loop/templates/daily-loop.yml");
  assert.match(daily, /--disallowedTools "[^"]*mcp__seofixkit__apply_cms_fixes/);
});
