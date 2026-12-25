export const MCP_TOOL_HEADER = "x-seofixkit-mcp-tool";
export const PRODUCT_EVENTS = new Set(["white_label_pdf", "mcp_call", "api_call"]);

/** @param {Env | null | undefined} env @param {unknown} ownerEmail @param {string} event */
export async function recordProductEvent(env, ownerEmail, event) {
  const owner = String(ownerEmail || "")
    .trim()
    .toLowerCase();
  if (!owner || !PRODUCT_EVENTS.has(event) || !env?.WAITLIST_DB) return;
  try {
    await env.WAITLIST_DB.prepare(
      `INSERT INTO product_events (owner_email, event, day, count) VALUES (?, ?, ?, 1)
       ON CONFLICT (owner_email, event, day) DO UPDATE SET count = count + 1`
    )
      .bind(owner, event, new Date().toISOString().slice(0, 10))
      .run();
  } catch {
    return;
  }
}
