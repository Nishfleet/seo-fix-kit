import { publicUrlStatus } from "../../shared/url-safety.js";
import { hostNameError } from "../../shared/public-check/url.js";
import { body, email, text, z } from "../lib/validation.js";
import { MIN_SUBMIT_MS, cleanMessageText, saveSupportMessage } from "./support.js";

const TOO_QUICK = "That was quick. Check the details, then press the button again.";

export const EMAIL_DOMAIN_TOO_LONG =
  "That email's domain is too long. Each part between the dots can have up to 63 characters, and the whole name up to 253.";

const FIELDS = ["agencySite", "clientSite", "email", "note", "company", "started"];

const site = (/** @type {string} */ missing) =>
  z.unknown().transform((value, ctx) => {
    const raw = String(value ?? "")
      .trim()
      .slice(0, 300);
    const status = raw ? publicUrlStatus(raw) : null;
    const host = status?.ok ? new URL(status.url).hostname : "";
    const tooLong = hostNameError(host);
    if (status?.ok && host.includes(".") && !tooLong) return status.url;
    ctx.addIssue({
      code: "custom",
      message: raw ? tooLong || "Enter a public website address, like example.com." : missing
    });
    return z.NEVER;
  });

const FreeFixBody = body({
  agencySite: site("Enter your agency's website."),
  clientSite: site("Enter the client site you want fixed."),
  email: email("Enter a work email we can reply to.").refine((value) => !hostNameError(value.split("@").pop()), {
    error: EMAIL_DOMAIN_TOO_LONG
  }),
  note: z
    .unknown()
    .optional()
    .transform((value) => cleanMessageText(value, 1000)),
  company: text(200),
  started: text(20)
});

export function freeFixMessage(
  /** @type {{ agencySite: string, clientSite: string, note: string }} */ { agencySite, clientSite, note }
) {
  return ["Free fix request", `Agency site: ${agencySite}`, `Client site: ${clientSite}`, note ? `Note: ${note}` : ""]
    .filter(Boolean)
    .join("\n");
}

export async function freeFixRequest(/** @type {Request} */ request, /** @type {Env} */ env, now = Date.now()) {
  const form = await request.formData().catch(() => null);
  const values = Object.fromEntries(FIELDS.map((key) => [key, String(form?.get(key) ?? "")]));
  const parsed = FreeFixBody.safeParse(values);
  if (!parsed.success) {
    const errors = /** @type {Record<string, string>} */ ({});
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] || "");
      if (key && !errors[key]) errors[key] = issue.message;
    }
    return { status: 400, values, errors };
  }
  const input = parsed.data;
  const started = Number(input.started);
  if (input.company) return { status: 303, sent: true };
  if (!(started > 0 && now - started >= MIN_SUBMIT_MS)) return { status: 400, values, errors: {}, error: TOO_QUICK };
  const saved = await saveSupportMessage(request, env, {
    email: input.email,
    message: freeFixMessage(input),
    pagePath: "/agencies",
    subject: `Free fix request: ${new URL(input.clientSite).hostname}`
  });
  if (!saved.ok)
    return { status: saved.status, values, errors: {}, error: /** @type {{ error: string }} */ (saved.body).error };
  return { status: 303, sent: true };
}
