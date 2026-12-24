import { lazy, route } from "../lib/route-kit.js";

const load_do_not_contact = () => import("../routes/do-not-contact.js");
const load_outreach_mail = () => import("../routes/outreach-mail.js");

const ROUTES = [
  ["get", "/api/outreach/mailbox", route, lazy(load_outreach_mail, "getMailbox")],
  ["post", "/api/outreach/mailbox/connect", route, lazy(load_outreach_mail, "startMailboxConnect")],
  ["get", "/api/outreach/mailbox/callback", route, lazy(load_outreach_mail, "finishMailboxConnect")],
  ["delete", "/api/outreach/mailbox", route, lazy(load_outreach_mail, "disconnectMailbox")],
  ["post", "/api/outreach/templates", route, lazy(load_outreach_mail, "writeTemplate")],
  ["delete", "/api/outreach/templates/:id", route, lazy(load_outreach_mail, "removeTemplate")],
  ["get", "/api/outreach/do-not-contact", route, lazy(load_do_not_contact, "getDoNotContact")],
  ["get", "/api/outreach/do-not-contact/check", route, lazy(load_do_not_contact, "checkDoNotContact")],
  ["post", "/api/outreach/do-not-contact", route, lazy(load_do_not_contact, "addToDoNotContact")],
  ["delete", "/api/outreach/do-not-contact/:entry", route, lazy(load_do_not_contact, "removeFromDoNotContact")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
