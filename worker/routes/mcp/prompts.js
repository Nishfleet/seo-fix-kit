import { PROMPT_LIBRARY } from "../../../shared/mcp-prompts.js";
import { z } from "zod";

export function promptListing() {
  return PROMPT_LIBRARY.map(({ name, title, description, argument }) => ({
    name,
    title,
    description,
    arguments: [{ name: argument.name, description: argument.description, required: true }]
  }));
}

/** @param {import("@modelcontextprotocol/server").McpServer} server */
export function registerPrompts(server) {
  for (const prompt of PROMPT_LIBRARY) {
    server.registerPrompt(
      prompt.name,
      {
        title: prompt.title,
        description: prompt.description,
        argsSchema: z.object({ [prompt.argument.name]: z.string().max(300).describe(prompt.argument.description) })
      },
      (/** @type {Record<string, unknown>} */ args) => ({
        messages: [
          {
            role: "user",
            content: { type: "text", text: prompt.template(String(args[prompt.argument.name] || "").slice(0, 300)) }
          }
        ]
      })
    );
  }
}
