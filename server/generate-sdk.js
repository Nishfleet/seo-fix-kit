import { writeFileSync } from "node:fs";
import { format } from "prettier";
import { OPENAPI } from "../shared/openapi.js";
import { javascriptSdk, pythonSdk } from "../shared/sdk-generator.js";

export const SDK_FILES = {
  "integrations/sdk-js/index.js": async () =>
    format(javascriptSdk(OPENAPI), { parser: "babel", printWidth: 120, trailingComma: "none" }),
  "integrations/sdk-python/seofixkit.py": async () => pythonSdk(OPENAPI)
};

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [file, build] of Object.entries(SDK_FILES)) {
    writeFileSync(new URL(`../${file}`, import.meta.url), await build());
    console.log(`Wrote ${file}`);
  }
}
