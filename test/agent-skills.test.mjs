import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { readOnlyKeyAllows } from "../worker/lib/auth.js";
import { mcpToolBlocks, mcpToolSource } from "./support/mcp-source.mjs";
import { agentSkillsHtml } from "../worker/routes/agent-skills-page.js";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const toolNames = new Set(
  [...mcpToolSource().matchAll(/(?:registerTool|[a-z]+Tool)\(\s*"([a-z]+_[a-z_]+)"/g)].map((match) => match[1])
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
  assert.doesNotMatch(
    daily,
    /github\.token|secrets\.GITHUB_TOKEN/,
    "the daily pull request isn't opened with GITHUB_TOKEN"
  );
  assert.match(daily, /permissions:\n(?:\s+[a-z-]+: [a-z]+\n)*\s+id-token: write\n/);
});

test("the weekly scoreboard can read which pull requests shipped, and can't change them", () => {
  const folder = "public/.well-known/agent-skills/seofixkit-seo-loop/templates";
  const workflow = read(`${folder}/weekly-scoreboard.yml`);
  assert.match(workflow, /permissions:\n(?:\s+[a-z-]+: [a-z]+\n)*\s+pull-requests: read\n/);
  assert.doesNotMatch(workflow, /: write\n/);
  assert.match(workflow, /uses: actions\/checkout@v\d/);
  const cron = read(`${folder}/crontab.txt`);
  const weeklyLine = cron.split("\n").find((line) => line.startsWith("0 9 * * 1 "));
  assert.match(weeklyLine, /^0 9 \* \* 1 cd "\$REPO" && /);
  for (const text of [workflow, weeklyLine]) {
    const allowed = text.match(/--allowedTools "([^"]+)"/)[1].split(",");
    const gh = allowed.filter((entry) => entry.startsWith("Bash("));
    assert.deepEqual(gh.sort(), ["Bash(gh pr list:*)", "Bash(gh pr view:*)"]);
  }
  for (const file of ["daily-loop.yml", "weekly-scoreboard.yml", "crontab.txt"]) {
    assert.doesNotMatch(read(`${folder}/${file}`), /Bash\(gh pr( merge)?:\*\)/, `${file} can't merge pull requests`);
  }
});

test("the Claude Code plugin isn't pinned to a version, so plugin updates pick up new commits", () => {
  const manifest = JSON.parse(read("plugins/seofixkit/.claude-plugin/plugin.json"));
  const marketplace = JSON.parse(read(".claude-plugin/marketplace.json"));
  const entry = marketplace.plugins.find((plugin) => plugin.name === manifest.name);
  assert.equal(entry.source, "./plugins/seofixkit");
  assert.equal(manifest.version, undefined, "a pinned version keeps installed copies on it until the string changes");
  assert.equal(entry.version, undefined, "a pinned version keeps installed copies on it until the string changes");
});

test("the scheduled loop templates name every MCP tool they allow, and each works with a read-only key", () => {
  const blocks = mcpToolBlocks();
  const readOnly = new Set();
  const destructive = new Set();
  blocks.forEach(({ name, body }) => {
    const annotations = body.match(/annotations:\s*(\{[^}]*\})/)?.[1] || "";
    if (/\.\.\.READ_ONLY(_WEB)?\b|readOnlyHint:\s*true/.test(annotations)) readOnly.add(name);
    if (/destructiveHint:\s*true/.test(annotations)) destructive.add(name);
  });
  assert.ok(readOnly.has("gsc_query") && readOnly.has("list_sites"));
  const toolRoutes = new Map(
    blocks.map(({ name, body }) => {
      const calls = [...body.matchAll(/call\(\s*[`"]([^`"]+)[`"]/g)];
      const routes = calls.map((call, at) => {
        const tail = body.slice(call.index, calls[at + 1]?.index ?? call.index + 400).slice(0, 400);
        return {
          path: call[1].replace(/\$\{[^}]+\}/g, "x").split("?")[0],
          method: tail.match(/method:\s*"([A-Z]+)"/)?.[1] || "GET"
        };
      });
      return [name, routes];
    })
  );
  assert.ok(toolRoutes.get("serp_results").some((route) => route.method === "POST"));
  assert.ok(!readOnlyKeyAllows("POST", "/v1/content-briefs"));
  const vettedWrites = new Set(["serp_results"]);
  const folder = "public/.well-known/agent-skills/seofixkit-seo-loop/templates";
  for (const file of ["daily-loop.yml", "weekly-scoreboard.yml", "crontab.txt"]) {
    const text = read(`${folder}/${file}`);
    const allowLists = [...text.matchAll(/--allowedTools "([^"]+)"/g)].map((match) => match[1].split(","));
    assert.ok(allowLists.length >= 1, `${file} has an allowlist`);
    for (const list of allowLists) {
      assert.ok(!list.includes("mcp__seofixkit"), `${file} never allows the whole server`);
      for (const entry of list.filter((item) => item.startsWith("Bash("))) {
        assert.match(
          entry,
          /^Bash\((git (status|diff|log|fetch|switch|checkout|add|commit|push)|gh pr (list|view|create|edit|comment)):\*\)$/,
          `${file} allows ${entry}`
        );
      }
      for (const entry of list.filter((item) => item.startsWith("mcp__seofixkit__"))) {
        const tool = entry.slice("mcp__seofixkit__".length);
        assert.ok(toolNames.has(tool), `${file} allows ${tool}, which isn't an MCP tool`);
        assert.ok(!destructive.has(tool), `${file} allows destructive ${tool}`);
        assert.ok(readOnly.has(tool) || vettedWrites.has(tool), `${file} allows write tool ${tool}`);
        for (const route of toolRoutes.get(tool) || []) {
          assert.ok(
            readOnlyKeyAllows(route.method, route.path),
            `${file} allows ${tool}, which a read-only key can't call`
          );
        }
      }
    }
    const denyLists = [...text.matchAll(/--disallowedTools "([^"]+)"/g)].map((match) => match[1].split(","));
    assert.equal(denyLists.length, allowLists.length, `${file} pairs each allowlist with a deny list`);
    for (const deny of denyLists) {
      assert.ok(
        deny.some((entry) => /^Read\(.*(seofixkit-mcp|mcp)\.json\)$/.test(entry)),
        `${file} denies reading the file that holds the API key`
      );
    }
    for (const enabled of text.matchAll(/enabled_tools = \[([^\]]+)\]/g)) {
      for (const [, tool] of enabled[1].matchAll(/"([a-z_]+)"/g)) {
        assert.ok(readOnly.has(tool) || vettedWrites.has(tool), `${file} enables write tool ${tool}`);
      }
    }
  }
});

test("installing the skills from the GitHub repo gets the product skills only, and the page shows that install line", () => {
  const verify = readFileSync(".claude/skills/verify/SKILL.md", "utf8");
  const frontmatter = verify.split("---")[1];
  assert.match(frontmatter, /metadata:\n\s+internal: true/);
  for (const newLook of [false, true]) {
    const page = agentSkillsHtml("https://seofixkit.com", { newLook })
      .split(/<[^>]*>/)
      .join("");
    assert.match(page, /npx skills add seofixkit\.com/);
    assert.match(page, /npx skills add Nishfleet\/seo-fix-kit/);
  }
});
