import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { statechart } from "../shared/billing-states.js";

export const OUTPUT = new URL("../docs/billing-states.md", import.meta.url);

export function billingStatesDoc() {
  return `# Billing states

Generated from \`shared/billing-states.js\` by \`npm run billing-states\`. Edit that file, not this one.

Every move an order or plan can make is listed there. The webhook replay tests (\`test/fix-pack-webhook-order.test.mjs\` and \`test/subscription-webhook-order.test.mjs\`) fail if the code ever makes a move that is not on these charts.

## Fix Pack and Repair Sprint orders (\`fix_requests.status\`)

\`\`\`mermaid
${statechart("fix_requests")}
\`\`\`

## Pro and Agency plans (\`offer_entitlements.status\`)

\`\`\`mermaid
${statechart("plans")}
\`\`\`
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(OUTPUT, billingStatesDoc());
