import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const fullVersion = (deployment) =>
  (deployment?.versions || []).find((version) => Number(version.percentage) === 100)?.version_id || "";

/** @param {any} list the JSON of `cf workers deployments list`, newest first
 * @returns {{ serving: string, previous: string }} */
export function rollbackTarget(list) {
  const deployments = Array.isArray(list) ? list : list?.deployments || list?.result?.deployments || [];
  const serving = fullVersion(deployments[0]);
  if (!serving) throw new Error("the newest deployment doesn't send all traffic to one version");
  const previous = deployments.map(fullVersion).find((id) => id && id !== serving) || "";
  if (!previous) throw new Error("no earlier version to roll back to in the recent deployments");
  return { serving, previous };
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href) {
  const { serving, previous } = rollbackTarget(JSON.parse(readFileSync(process.argv[2], "utf8")));
  console.log(`serving=${serving}`);
  console.log(`previous=${previous}`);
}
