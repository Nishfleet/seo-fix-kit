import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { WEBHOOK_EVENT_DETAILS, WEBHOOK_EVENT_SAMPLES, WEBHOOK_EVENTS } from "../shared/webhook-events.js";

const ROOT = new URL("../", import.meta.url);
export const OUTPUTS = {
  "integrations/zapier/events.js": "esm",
  "integrations/n8n/nodes/events.js": "cjs"
};

export function integrationEvents() {
  const missing = WEBHOOK_EVENTS.filter((event) => !WEBHOOK_EVENT_DETAILS[event] || !WEBHOOK_EVENT_SAMPLES[event]);
  const extra = Object.keys(WEBHOOK_EVENT_DETAILS).filter((event) => !WEBHOOK_EVENTS.includes(event));
  if (missing.length || extra.length)
    throw new Error(
      `WEBHOOK_EVENT_DETAILS or WEBHOOK_EVENT_SAMPLES is out of step: missing ${missing.join(", ")} extra ${extra.join(", ")}`
    );
  return WEBHOOK_EVENTS.map((value) => {
    const [name, description] = WEBHOOK_EVENT_DETAILS[value];
    return { name, value, description, sample: WEBHOOK_EVENT_SAMPLES[value] };
  });
}

export function eventsSource(format) {
  const events = integrationEvents().map(({ sample, ...event }) => (format === "cjs" ? event : { ...event, sample }));
  const body = JSON.stringify(events, null, 2);
  return format === "cjs"
    ? `const EVENTS = ${body};\n\nmodule.exports = { EVENTS };\n`
    : `export const EVENTS = ${body};\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [path, format] of Object.entries(OUTPUTS)) writeFileSync(new URL(path, ROOT), eventsSource(format));
}
