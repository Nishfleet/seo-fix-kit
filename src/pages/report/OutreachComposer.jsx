import { useEffect, useMemo, useRef, useState } from "react";
import {
  FOLLOW_UP_DAYS,
  MAX_FOLLOW_UPS,
  fillTemplate,
  pitchVariables,
  proofLines,
  templateFor,
  unfilledFields
} from "../../../shared/outreach-mail.js";
import { isEmail } from "../../../shared/outreach-mail.js";
import { recentContactNote } from "../../../shared/do-not-contact.js";
import {
  checkDoNotContact,
  connectMailbox,
  fetchLinkOutreach,
  runLinkOutreach,
  saveOutreachTemplate,
  sendOutreachEmail
} from "../../lib/requests.js";
import StatusMessage from "../../StatusMessage.jsx";
import { useFieldErrors } from "../../lib/use-field-errors.jsx";
import { BusyButton } from "../../components/BusyButton.jsx";
import { useFocusWhenGone } from "../../lib/use-focus-when-gone.js";
import { focusRevealed } from "../../lib/focus-revealed.js";
import { forCount } from "../../../shared/for-count.js";
import { settleField } from "../../lib/settle-field.js";

const PROVIDER_LABELS = { google: "Gmail", microsoft: "Outlook" };

function MailboxConnect({ mailbox }) {
  const [error, setError] = useState("");
  async function connect(provider) {
    setError("");
    try {
      const { url } = await connectMailbox(provider, `${window.location.pathname}${window.location.search}`);
      window.location.assign(url);
    } catch (failure) {
      setError(failure.message);
    }
  }
  const on = Object.entries(mailbox.providers || {}).filter(([, enabled]) => enabled);
  if (!on.length) return <StatusMessage>Sending from your mailbox isn’t switched on yet.</StatusMessage>;
  return (
    <div className="outreach-connect">
      <p>
        {mailbox.mailbox?.status === "needs_reconnect"
          ? mailbox.mailbox.lastError
          : "Emails go from your own mailbox, so replies land in your inbox and nothing looks automated."}
      </p>
      <div className="link-engine-actions">
        {on.map(([provider]) => (
          <button className="app-button" key={provider} onClick={() => connect(provider)} type="button">
            Connect {PROVIDER_LABELS[provider]}
          </button>
        ))}
      </div>
      {error && <StatusMessage tone="error">{error}</StatusMessage>}
    </div>
  );
}

const proofKey = (site) => `outreach-proof:${site}`;

function savedProof(site) {
  try {
    return JSON.parse(window.localStorage.getItem(proofKey(site)) || "{}") || {};
  } catch {
    return {};
  }
}

/** @param {{ site: string, proof: any, onChange: (next: any) => void }} props */
function ProofFields({ site, proof, onChange }) {
  /** @param {string} key @param {string} value */
  function set(key, value) {
    const next = { ...proof, [key]: value };
    try {
      window.localStorage.setItem(proofKey(site), JSON.stringify(next));
    } catch {
      void next;
    }
    onChange(next);
  }
  return (
    <fieldset className="outreach-proof">
      <legend>What lets the writer say yes</legend>
      <p className="field-note">
        List writers add products they can check. Fill in what you can, and it goes into the email. It’s kept for {site}{" "}
        on this device.
      </p>
      <label htmlFor={`outreach-login-${site}`}>A login to try it</label>
      <input
        id={`outreach-login-${site}`}
        onChange={(event) => set("testLogin", event.target.value)}
        placeholder="A free account at example.com/try, no card needed"
        value={proof.testLogin || ""}
      />
      <label htmlFor={`outreach-pricing-${site}`}>Your pricing today</label>
      <input
        id={`outreach-pricing-${site}`}
        onChange={(event) => set("pricing", event.target.value)}
        placeholder="From $29 a month, example.com/pricing"
        value={proof.pricing || ""}
      />
      <label htmlFor={`outreach-number-${site}`}>One number nobody else has</label>
      <input
        id={`outreach-number-${site}`}
        onChange={(event) => set("number", event.target.value)}
        placeholder="1,240 shops switched from spreadsheets this year"
        value={proof.number || ""}
      />
    </fieldset>
  );
}

export function OutreachComposer({ reportId, site, opportunity, mailbox, onSent, onClose }) {
  const checks = useFieldErrors();
  const [proof, setProof] = useState(() => savedProof(site));
  const variables = useMemo(() => pitchVariables(opportunity, { site, proof }), [opportunity, site, proof]);
  const shownProof = useRef(variables.proof_lines);
  const [templateId, setTemplateId] = useState(() => templateFor(opportunity).id);
  const template = mailbox.templates.find((row) => row.id === templateId) || mailbox.templates[0];
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState(() => fillTemplate(template.subject, variables));
  const [body, setBody] = useState(() => fillTemplate(template.body, variables));
  const [followUps, setFollowUps] = useState(() =>
    mailbox.followUps.slice(0, MAX_FOLLOW_UPS).map((text, index) => ({
      on: true,
      days: index === 0 ? 3 : 5,
      body: fillTemplate(text, variables)
    }))
  );
  const [contacts, setContacts] = useState({ status: "loading", rows: [], pages: [] });
  const [state, setState] = useState({ busy: false, message: "", tone: "" });

  useEffect(() => {
    let live = true;
    fetchLinkOutreach(reportId, "contacts", `domain=${encodeURIComponent(opportunity.domain)}`).then(
      (payload) => {
        if (!live) return;
        const found = payload.contacts || {};
        setContacts({ status: "ready", rows: found.emails || [], pages: found.pages || [] });
        if (found.emails?.[0]) setTo((current) => current || found.emails[0]);
      },
      () => live && setContacts({ status: "ready", rows: [], pages: [] })
    );
    return () => {
      live = false;
    };
  }, [reportId, opportunity.domain]);

  const [contactCheck, setContactCheck] = useState({ blocked: null, warning: "" });

  useEffect(() => {
    let live = true;
    const address = to.trim();
    const timer = setTimeout(
      () => {
        checkDoNotContact({ domain: opportunity.domain, site, ...(isEmail(address) ? { to: address } : {}) }).then(
          (payload) =>
            live &&
            setContactCheck({
              blocked: payload.blocked || null,
              warning: recentContactNote(payload.contactedElsewhere)
            }),
          () => live && setContactCheck({ blocked: null, warning: "" })
        );
      },
      isEmail(address) ? 350 : 0
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [to, opportunity.domain, site]);

  async function writeWithAi() {
    setState({ busy: true, message: "", tone: "" });
    try {
      const { draft } = await runLinkOutreach(reportId, "draft", { domain: opportunity.domain });
      settleField(setSubject, subject, draft.subject);
      settleField(setBody, body, draft.body);
      setState({ busy: false, message: "", tone: "" });
    } catch (error) {
      setState({ busy: false, message: error.message, tone: "error" });
    }
  }

  /** @param {any} next */
  function changeProof(next) {
    const before = shownProof.current;
    const after = proofLines(next);
    shownProof.current = after;
    setProof(next);
    setBody((current) => (current.includes(before) ? current.replace(before, after) : current));
  }

  function pickTemplate(id) {
    const next = mailbox.templates.find((row) => row.id === id);
    if (!next) return;
    setTemplateId(id);
    setSubject(fillTemplate(next.subject, variables));
    setBody(fillTemplate(next.body, variables));
  }

  const blanks = unfilledFields(`${subject}\n${body}\n${followUps.map((row) => (row.on ? row.body : "")).join("\n")}`);
  const connected = mailbox.mailbox?.status === "active";

  async function send(event) {
    event.preventDefault();
    setState({ busy: true, message: "", tone: "" });
    try {
      await sendOutreachEmail(reportId, {
        domain: opportunity.domain,
        to,
        subject,
        body,
        followUps: followUps.filter((row) => row.on).map(({ days, body: text }) => ({ days, body: text }))
      });
      setState({ busy: false, message: `Sent to ${to}.`, tone: "" });
      onSent();
    } catch (error) {
      setState({ busy: false, message: error.message, tone: "error" });
    }
  }

  const [templateName, setTemplateName] = useState(null);
  const templateButton = useFocusWhenGone(templateName !== null);

  async function saveAsTemplate() {
    if (!templateName?.trim()) return;
    try {
      await saveOutreachTemplate({ name: templateName.trim(), subject, body });
      setTemplateName(null);
      setState({ busy: false, message: "Template saved. It’s in the list next time.", tone: "" });
    } catch (error) {
      setState({ busy: false, message: error.message, tone: "error" });
    }
  }

  return (
    <form
      {...checks.formProps}
      className="outreach-composer"
      onSubmit={checks.guard(send)}
      aria-label={`Email ${opportunity.domain}`}
    >
      <div className="outreach-composer-head">
        <h4>Email {opportunity.domain}</h4>
        <button className="app-button-secondary" onClick={onClose} type="button">
          Close
        </button>
      </div>
      {!connected && <MailboxConnect mailbox={mailbox} />}
      <label htmlFor={`outreach-to-${opportunity.domain}`}>To</label>
      <input
        {...checks.fieldProps(`outreach-to-${opportunity.domain}`, "To")}
        autoComplete="off"
        list={`outreach-contacts-${opportunity.domain}`}
        onChange={(event) => setTo(event.target.value)}
        placeholder={contacts.status === "loading" ? "Looking for a contact on their site…" : "editor@example.com"}
        required
        type="email"
        value={to}
      />
      {checks.errorFor(`outreach-to-${opportunity.domain}`)}
      <datalist id={`outreach-contacts-${opportunity.domain}`}>
        {contacts.rows.map((email) => (
          <option key={email} value={email} />
        ))}
      </datalist>
      {contacts.status === "ready" && (
        <p className="field-note">
          {contacts.rows.length ? (
            <>Found on their site: {contacts.rows.join(", ")}.</>
          ) : (
            <>No public email on their site.{contacts.pages.length ? <> Try {contacts.pages[0]}.</> : ""}</>
          )}
        </p>
      )}
      <label htmlFor={`outreach-template-${opportunity.domain}`}>Template</label>
      <select
        id={`outreach-template-${opportunity.domain}`}
        onChange={(event) => pickTemplate(event.target.value)}
        value={templateId}
      >
        {mailbox.templates.map((row) => (
          <option key={row.id} value={row.id}>
            {row.name}
          </option>
        ))}
      </select>
      <BusyButton
        className="app-button-secondary outreach-ai"
        disabled={state.busy}
        onClick={writeWithAi}
        type="button"
      >
        Write it for this site with AI
      </BusyButton>
      {(template.body || "").includes("{proof_lines}") && (
        <ProofFields onChange={changeProof} proof={proof} site={site} />
      )}
      <label htmlFor={`outreach-subject-${opportunity.domain}`}>Subject</label>
      <input
        {...checks.fieldProps(`outreach-subject-${opportunity.domain}`, "Subject")}
        onChange={(event) => setSubject(event.target.value)}
        required
        value={subject}
      />
      {checks.errorFor(`outreach-subject-${opportunity.domain}`)}
      <label htmlFor={`outreach-body-${opportunity.domain}`}>Message</label>
      <textarea
        {...checks.fieldProps(`outreach-body-${opportunity.domain}`, "Message")}
        onChange={(event) => setBody(event.target.value)}
        required
        rows={9}
        value={body}
      />
      {checks.errorFor(`outreach-body-${opportunity.domain}`)}
      <fieldset className="outreach-follow-ups">
        <legend>Follow-ups, sent only if they don’t reply</legend>
        {connected && !mailbox.mailbox.canRead && (
          <p className="field-note">
            Gmail doesn’t let us see replies yet, so press Replied on this site when they answer. That stops the
            follow-ups.
          </p>
        )}
        {followUps.map((row, index) => (
          <div className="outreach-follow-up" key={index}>
            <label>
              <input
                checked={row.on}
                onChange={(event) =>
                  setFollowUps((rows) =>
                    rows.map((item, i) => (i === index ? { ...item, on: event.target.checked } : item))
                  )
                }
                type="checkbox"
              />
              Follow-up {index + 1}
            </label>
            <select
              aria-label={`Days before follow-up ${index + 1}`}
              disabled={!row.on}
              onChange={(event) =>
                setFollowUps((rows) =>
                  rows.map((item, i) => (i === index ? { ...item, days: Number(event.target.value) } : item))
                )
              }
              value={row.days}
            >
              {FOLLOW_UP_DAYS.map((days) => (
                <option key={days} value={days}>
                  {days} {forCount(days, "day", "days")} later
                </option>
              ))}
            </select>
            <textarea
              aria-label={`Follow-up ${index + 1} message`}
              disabled={!row.on}
              onChange={(event) =>
                setFollowUps((rows) =>
                  rows.map((item, i) => (i === index ? { ...item, body: event.target.value } : item))
                )
              }
              rows={4}
              value={row.body}
            />
          </div>
        ))}
      </fieldset>
      {blanks.length > 0 && (
        <p className="field-note">
          {opportunity.brokenLink && blanks.includes("my_page")
            ? "Put the address of your page that replaces the dead link in place of {my_page}. "
            : ""}
          Fill in or remove {blanks.map((key) => `{${key}}`).join(", ")} before sending.
        </p>
      )}
      {contactCheck.blocked && (
        <StatusMessage tone="error">
          {contactCheck.blocked.entry} is on your do-not-contact list ({contactCheck.blocked.reasonLabel.toLowerCase()}
          {contactCheck.blocked.sourceSite ? <>, from {contactCheck.blocked.sourceSite}</> : ""}), so it can’t be sent.
          Take it off the list first if they’ve agreed to hear from you.
        </StatusMessage>
      )}
      {!contactCheck.blocked && contactCheck.warning && (
        <StatusMessage>{contactCheck.warning} Check it isn’t the same pitch twice.</StatusMessage>
      )}
      {state.message && <StatusMessage tone={state.tone || undefined}>{state.message}</StatusMessage>}
      <div className="link-engine-actions">
        <BusyButton
          className="app-button"
          disabled={!connected || state.busy || blanks.length > 0 || Boolean(contactCheck.blocked)}
          type="submit"
        >
          {state.busy ? (
            "Sending…"
          ) : connected ? (
            <>Send from {mailbox.mailbox.email || PROVIDER_LABELS[mailbox.mailbox.provider]}</>
          ) : (
            "Connect a mailbox to send"
          )}
        </BusyButton>
        {templateName === null ? (
          <button
            className="app-button-secondary"
            onClick={() => setTemplateName("")}
            ref={templateButton}
            type="button"
          >
            Save as template
          </button>
        ) : (
          <>
            <input
              aria-label="Template name"
              onChange={(event) => setTemplateName(event.target.value)}
              placeholder="Template name"
              ref={focusRevealed}
              value={templateName}
            />
            <BusyButton
              className="app-button-secondary"
              disabled={!templateName.trim()}
              onClick={saveAsTemplate}
              type="button"
            >
              Save template
            </BusyButton>
          </>
        )}
      </div>
    </form>
  );
}
