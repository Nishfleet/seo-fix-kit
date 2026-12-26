import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const eslint = new ESLint({ cwd: fileURLToPath(new URL("..", import.meta.url)) });
const rule = "no-restricted-syntax";

async function refusals(jsx) {
  const [result] = await eslint.lintText(`export const Probe = (props) => ${jsx};\n`, {
    filePath: "src/components/Probe.jsx"
  });
  return result.messages.filter((message) => message.ruleId === rule).length;
}

test("lint refuses a control that turns disabled while busy and would drop focus", async () => {
  for (const jsx of [
    '<button disabled={props.save.isPending} type="button">Save</button>',
    '<button disabled={!props.ready} type="button">Save</button>',
    '<input disabled={props.save.isPending} type="checkbox" />',
    '<select disabled={props.status === "loading"} />',
    "<fieldset disabled={props.busy} />"
  ])
    assert.equal(await refusals(jsx), 1, jsx);
});

test("lint allows a control that is unavailable for a reason its own press did not cause", async () => {
  for (const jsx of ["<input disabled={props.row.closed} />", '<button disabled tabIndex={-1} type="button" />'])
    assert.equal(await refusals(jsx), 0, jsx);
});

test("no control in the app turns disabled while busy", async () => {
  const results = await eslint.lintFiles(["src/**/*.jsx"]);
  const found = results.flatMap((result) =>
    result.messages.filter((message) => message.ruleId === rule).map((message) => `${result.filePath}:${message.line}`)
  );
  assert.deepEqual(found, []);
});
