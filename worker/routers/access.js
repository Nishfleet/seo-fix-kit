import { lazy, paramRoute, route } from "../lib/route-kit.js";
import * as access from "../routes/access.js";

const load_account = () => import("../routes/account.js");
const load_account_recovery = () => import("../routes/account-recovery.js");
const load_email_change = () => import("../routes/email-change.js");
const load_email_preferences = () => import("../routes/email-preferences.js");
const load_heard_about = () => import("../routes/heard-about.js");
const load_ip_allowlist = () => import("../routes/ip-allowlist.js");
const load_passkeys = () => import("../routes/passkeys.js");
const load_sso = () => import("../routes/sso.js");
const load_workspace_security = () => import("../routes/workspace-security.js");

const ROUTES = [
  ["post", "/api/waitlist", route, access.joinWaitlist],
  ["post", "/api/access/request", route, access.requestAccessLink],
  ["post", "/api/access/verify", route, access.verifyAccessLink],
  ["post", "/api/access/verify-code", route, access.verifyAccessCode],
  ["get", "/api/sso/providers", route, lazy(load_sso, "getSsoProviders")],
  ["get", "/api/sso/settings", route, lazy(load_sso, "getSsoSettings")],
  ["post", "/api/sso/settings", route, lazy(load_sso, "saveSsoSettings")],
  ["post", "/api/sso/verify", route, lazy(load_sso, "verifySsoDomain")],
  ["post", "/api/access/track", route, access.recordAccessBeacon],
  ["post", "/api/beta/login", route, access.betaLogin],
  ["get", "/api/beta/session", route, access.betaSession],
  ["post", "/api/beta/logout", route, access.betaLogout],
  ["post", "/api/passkeys/login/options", route, lazy(load_passkeys, "passkeyLoginOptions")],
  ["post", "/api/passkeys/login", route, lazy(load_passkeys, "passkeyLogin")],
  ["post", "/api/passkeys/register/options", route, lazy(load_passkeys, "passkeyRegisterOptions")],
  ["post", "/api/passkeys/register", route, lazy(load_passkeys, "registerPasskey")],
  ["patch", "/api/passkeys/:id", route, lazy(load_passkeys, "renamePasskey")],
  ["delete", "/api/passkeys/:id", route, lazy(load_passkeys, "deletePasskey")],
  ["get", "/api/account/security", route, lazy(load_passkeys, "getAccountSecurity")],
  ["post", "/api/account/sessions/revoke", route, lazy(load_passkeys, "revokeSession")],
  ["post", "/api/account/sessions/revoke-all", route, lazy(load_passkeys, "revokeAllSessions")],
  ["get", "/api/account/ip-allowlist", route, lazy(load_ip_allowlist, "getIpAllowlist")],
  ["put", "/api/account/ip-allowlist", route, lazy(load_ip_allowlist, "saveIpAllowlist")],
  ["get", "/api/account/team-sign-in", route, lazy(load_workspace_security, "getTeamSignIn")],
  ["put", "/api/account/team-sign-in", route, lazy(load_workspace_security, "saveTeamSignIn")],
  ["post", "/api/account/team-sign-in/passkeys/:id", route, lazy(load_workspace_security, "decideHeldPasskey")],
  ["get", "/api/account/summary", route, lazy(load_account, "getAccountSummary")],
  ["post", "/api/account/delete", route, lazy(load_account, "deleteOwnAccount")],
  ["post", "/api/account/email", route, lazy(load_email_change, "startEmailChange")],
  ["get", "/account/email-change", route, lazy(load_email_change, "showEmailChange")],
  ["post", "/account/email-change", route, lazy(load_email_change, "finishEmailChange")],
  ["get", "/account/email-change/cancel", route, lazy(load_email_change, "showEmailChangeCancel")],
  ["post", "/account/email-change/cancel", route, lazy(load_email_change, "finishEmailChangeCancel")],
  ["get", "/api/account/recovery", route, lazy(load_account_recovery, "getAccountRecovery")],
  ["put", "/api/account/recovery/contact", route, lazy(load_account_recovery, "saveRecoveryContact")],
  ["delete", "/api/account/recovery/contact", route, lazy(load_account_recovery, "deleteRecoveryContact")],
  ["post", "/api/account/recovery/cancel", route, lazy(load_account_recovery, "cancelAccountRecovery")],
  ["get", "/account/recovery", route, lazy(load_account_recovery, "showRecoveryStart")],
  ["post", "/account/recovery", route, lazy(load_account_recovery, "askRecovery")],
  ["get", "/account/recovery/accept", route, lazy(load_account_recovery, "showRecoveryInvite")],
  ["post", "/account/recovery/accept", route, lazy(load_account_recovery, "finishRecoveryInvite")],
  ["get", "/account/recovery/continue", route, lazy(load_account_recovery, "showRecoveryContinue")],
  ["post", "/account/recovery/start", route, lazy(load_account_recovery, "beginRecovery")],
  ["post", "/account/recovery/finish", route, lazy(load_account_recovery, "completeRecovery")],
  ["get", "/account/recovery/cancel", route, lazy(load_account_recovery, "showRecoveryCancel")],
  ["post", "/account/recovery/cancel", route, lazy(load_account_recovery, "finishRecoveryCancel")],
  ["get", "/api/account/export", route, lazy(load_account, "exportOwnAccount")],
  ["get", "/api/account/heard-about", route, lazy(load_heard_about, "getHeardAbout")],
  ["post", "/api/account/heard-about", route, lazy(load_heard_about, "saveHeardAbout")],
  ["get", "/api/account/audit-log", route, lazy(load_account, "getAuditLog")],
  ["get", "/api/account/regional", route, lazy(load_account, "getRegionalSettings")],
  ["post", "/api/account/regional", route, lazy(load_account, "saveRegionalSettings")],
  ["post", "/api/account/email-language", route, lazy(load_account, "saveEmailLanguage")],
  ["get", "/api/account/search-term-sharing", route, lazy(load_account, "getSearchTermSharing")],
  ["post", "/api/account/search-term-sharing", route, lazy(load_account, "saveSearchTermSharing")],
  ["get", "/api/account/email-preferences", route, lazy(load_email_preferences, "getEmailPreferences")],
  ["post", "/api/account/email-preferences", route, lazy(load_email_preferences, "saveEmailPreferences")],
  ["get", "/email/unsubscribe/:token/marketing", route, lazy(load_email_preferences, "showMarketingUnsubscribe")],
  ["post", "/email/unsubscribe/:token/marketing", route, lazy(load_email_preferences, "confirmMarketingUnsubscribe")],
  ["get", "/email/unsubscribe/:token/team-due", route, lazy(load_email_preferences, "showTeamDueUnsubscribe")],
  ["post", "/email/unsubscribe/:token/team-due", route, lazy(load_email_preferences, "confirmTeamDueUnsubscribe")],
  ["get", "/email/unsubscribe/:token", route, lazy(load_email_preferences, "showUnsubscribe")],
  ["post", "/email/unsubscribe/:token", route, lazy(load_email_preferences, "confirmUnsubscribe")],
  ["get", "/email/client-unsubscribe/:token", route, lazy(load_email_preferences, "showClientUnsubscribe")],
  ["post", "/email/client-unsubscribe/:token", route, lazy(load_email_preferences, "confirmClientUnsubscribe")],
  ["get", "/email/review-unsubscribe/:token", route, lazy(load_email_preferences, "showReviewUnsubscribe")],
  ["post", "/email/review-unsubscribe/:token", route, lazy(load_email_preferences, "confirmReviewUnsubscribe")],
  ["get", "/api/sso/:provider/start", paramRoute, lazy(load_sso, "startSso")],
  ["get", "/api/sso/:provider/callback", paramRoute, lazy(load_sso, "finishSso")]
];

export function register(app) {
  for (const [method, path, wrap, handler] of ROUTES) app[method](path, wrap(handler));
}
