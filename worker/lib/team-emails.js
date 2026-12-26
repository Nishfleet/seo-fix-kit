import {
  emailButton,
  emailEyebrow,
  emailFootnote,
  emailHeading,
  emailList,
  emailSubheading,
  emailText
} from "../../shared/email-layout.js";
import { dictionaryFor, emailDateLocale, localizeEmail, recipientLanguage, same } from "./email-language.js";
import { emailSender, sendWorkerEmail } from "./email.js";
import { deliverAlertEmail } from "./alert-delivery.js";

/** @typedef {((text: string) => string) & { locale?: string }} Translate */
/** @typedef {{ title: string, host?: string, dueOn?: string }} DueFix */

const ROLE_LEADS = {
  admin: "You can now manage teammates, connections and every report in this workspace.",
  editor: "You can now run audits, assign problems and mark fixes in this workspace.",
  viewer: "You can now read every report and its proof in this workspace."
};

/** @param {unknown} dueOn @param {Translate} [t] */
export function dueLabel(dueOn, t = same) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dueOn || ""))) return "";
  const locale = emailDateLocale(t);
  return new Date(`${dueOn}T12:00:00Z`).toLocaleDateString(locale, {
    day: "numeric",
    month: /^en\b/i.test(locale) ? "short" : "long",
    year: "numeric",
    timeZone: "UTC"
  });
}

/** @param {Translate} t @param {string} label @param {string} value */
const labelled = (t, label, value) => `${t(label)}: ${value}`;

/** @param {{ ownerEmail: string, role?: string, appOrigin: string, hosts?: string[], t?: Translate }} invite */
export function teamInviteMessage({ ownerEmail, role = "editor", appOrigin, hosts = [], t = same }) {
  const subject = t("You're invited to an SEO Fix Kit workspace");
  const lead = t(
    ROLE_LEADS[/** @type {keyof typeof ROLE_LEADS} another role falls back below */ (role)] || ROLE_LEADS.editor
  );
  const details = [
    labelled(t, "Workspace owner", ownerEmail),
    labelled(t, "Sites", hosts.length ? hosts.join(", ") : t("All sites"))
  ];
  const how = t(
    "Sign in with this email address and choose Join on your Overview. Until you do, nobody can use this invite to act as you. The switcher at the top takes you back to your own workspace."
  );
  const href = `${appOrigin}/beta`;
  const label = t("Review the invite");
  const why = t(
    "You get this because a workspace owner invited your email as a teammate. Ignore it if you don't know them."
  );
  const html = [
    emailEyebrow(t("Team invite")),
    emailHeading(subject),
    emailText(lead),
    ...details.map((line) => emailText(line, { size: 14 })),
    emailText(how),
    emailButton(href, label, t),
    emailFootnote(why)
  ].join("");
  const text = [subject, "", lead, "", ...details, "", how, "", `${label}: ${href}`, "", why].join("\n");
  return { subject, html, text, preheader: lead, tag: "team-invite" };
}

/** @param {{ assignerEmail: string, items?: { title: string, pageLabel?: string, dueOn?: string }[], reportId: string, appOrigin: string, t?: Translate }} assignment */
export function teamAssignedMessage({ assignerEmail, items = [], reportId, appOrigin, t = same }) {
  const count = items.length;
  const subject =
    count === 1 ? `${t("Assigned to you")}: ${items[0].title}` : `${t("New problems assigned to you")} (${count})`;
  const lead = labelled(t, "Assigned by", assignerEmail);
  const lines = items.slice(0, 10).map((item) => {
    const due = dueLabel(item.dueOn, t);
    return `${item.title}${item.pageLabel ? ` (${item.pageLabel})` : ""}${due ? ` · ${labelled(t, "Due", due)}` : ""}`;
  });
  const href = `${appOrigin}/beta/reports/${encodeURIComponent(reportId)}`;
  const label = t("Open the report");
  const why = t("You get this when a teammate assigns you a problem.");
  const html = [
    emailEyebrow(t("Assigned to you")),
    emailHeading(subject),
    emailText(lead),
    ...lines.map((line) => emailText(line, { size: 14 })),
    emailButton(href, label, t),
    emailFootnote(why)
  ].join("");
  const text = [subject, "", lead, "", ...lines, "", `${label}: ${href}`, "", why].join("\n");
  return { subject, html, text, preheader: lead, tag: "team-assigned" };
}

/** @param {DueFix} item */
const fixLine = (item) => `${item.title}${item.host ? ` · ${item.host}` : ""}`;

/** @param {{ overdue?: DueFix[], today?: DueFix[], tomorrow?: DueFix[], appOrigin: string, unsubscribeUrl?: string, t?: Translate }} due */
export function teamDueMessage({ overdue = [], today = [], tomorrow = [], appOrigin, unsubscribeUrl = "", t = same }) {
  const late = overdue.length;
  const subject = late
    ? t("You have overdue fixes")
    : today.length
      ? t("You have fixes due today")
      : t("You have fixes due tomorrow");
  const lead = late
    ? t("These fixes assigned to you are past their due date. Ship them or agree a new date with your team.")
    : t("A heads-up on the fixes assigned to you that are coming due.");
  const groups = /** @type {[string, string[], string, string][]} title, lines, tone and mark of each group */ ([
    [
      `${t("Overdue")} (${late})`,
      overdue.map((item) => `${fixLine(item)} · ${t(`due ${dueLabel(item.dueOn, t)}`)}`),
      "bad",
      "!"
    ],
    [`${t("Due today")} (${today.length})`, today.map(fixLine), "accent", "&bull;"],
    [`${t("Due tomorrow")} (${tomorrow.length})`, tomorrow.map(fixLine), "accent", "&bull;"]
  ]).filter(([, lines]) => lines.length);
  const href = `${appOrigin}/beta/reports`;
  const label = t("Open my fixes");
  const why = t("You get this once a day when a fix assigned to you is overdue or due soon.");
  const stop = t("Stop these emails");
  const html = [
    emailEyebrow(t("My fixes")),
    emailHeading(subject),
    emailText(lead),
    ...groups.map(
      ([title, lines, tone, mark]) =>
        emailSubheading(title) + emailList(lines.slice(0, 15), { tone: /** @type {any} */ (tone), mark })
    ),
    emailButton(href, label, t),
    emailFootnote(why, unsubscribeUrl ? { unsubscribeUrl, unsubscribeLabel: stop } : {})
  ].join("");
  const text = [
    subject,
    "",
    lead,
    ...groups.flatMap(([title, lines]) => ["", `${title}:`, ...lines.slice(0, 15).map((line) => `- ${line}`)]),
    "",
    `${label}: ${href}`,
    "",
    why,
    ...(unsubscribeUrl ? [`${stop}: ${unsubscribeUrl}`] : [])
  ].join("\n");
  return { subject, html, text, preheader: lead, tag: "team-due" };
}

/** @param {Env} env @param {string} to @param {Parameters<typeof localizeEmail>[0]} build @param {string} [ownerEmail] */
export async function sendTeamEmail(env, to, build, ownerEmail = "") {
  if (!env.EMAIL || !emailSender(env) || !to) return false;
  try {
    const language = await recipientLanguage(env, to, ownerEmail);
    const message = await localizeEmail(build, await dictionaryFor(env, language), language);
    await sendWorkerEmail(env, { to, ...message });
    return true;
  } catch {
    return false;
  }
}

/** @param {Env} env @param {string} to @param {Parameters<typeof localizeEmail>[0]} build @param {string} [ownerEmail] */
export async function sendTeamAlertEmail(env, to, build, ownerEmail = "") {
  if (!to) return false;
  const outcome = await deliverAlertEmail(env, {
    to,
    build: async () => {
      const language = await recipientLanguage(env, to, ownerEmail);
      return localizeEmail(build, await dictionaryFor(env, language), language);
    }
  });
  return outcome === "sent";
}

/** @param {{ eyebrow: string, subject: string, from: string, body: unknown, link: string, why: string, tag: string, t: Translate }} parts */
function commentMessage({ eyebrow, subject, from, body, link, why, tag, t }) {
  const quote = String(body || "").slice(0, 600);
  const sender = labelled(t, "From", from);
  const label = t("Reply in SEO Fix Kit");
  const html = [
    emailEyebrow(eyebrow),
    emailHeading(subject),
    emailText(sender, { size: 14 }),
    emailText(quote, { tone: "muted" }),
    emailButton(link, label, t),
    emailFootnote(why)
  ].join("");
  const text = [subject, "", sender, "", quote, "", `${label}: ${link}`, "", why].join("\n");
  return { subject, html, text, preheader: quote.slice(0, 120), tag };
}

/** @param {{ authorEmail: string, issueTitle: string, body: unknown, link: string, t?: Translate }} mention */
export function teamMentionMessage({ authorEmail, issueTitle, body, link, t = same }) {
  return commentMessage({
    eyebrow: t("Mentioned"),
    subject: `${t("You were mentioned")}: ${issueTitle}`,
    from: authorEmail,
    body,
    link,
    why: t("You get this when a teammate mentions you in a comment."),
    tag: "team-mention",
    t
  });
}

/** @param {{ clientEmail: string, issueTitle: string, body: unknown, link: string, t?: Translate }} comment */
export function clientCommentMessage({ clientEmail, issueTitle, body, link, t = same }) {
  return commentMessage({
    eyebrow: t("Client comment"),
    subject: `${t("New client comment")}: ${issueTitle}`,
    from: clientEmail,
    body,
    link,
    why: t("You get this when a client comments in your client portal."),
    tag: "client-comment",
    t
  });
}
