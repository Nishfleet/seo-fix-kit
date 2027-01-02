/** @param {{ schedule: any, open?: boolean, opener?: import("react").Ref<HTMLButtonElement>, onOpen?: () => void }} props
 * @returns {import("react").ReactNode} what a site's Settings shows about client emails before the form is opened.
 * The form's module draws these lines too, so the space they take is held while it loads. */
export function ClientRecipientsLine({ schedule, open = false, opener, onOpen }) {
  const saved = schedule.clientEmails || [];
  const unsubscribed = schedule.unsubscribedEmails || [];
  return (
    <>
      {!open && (
        <p className="site-row-uptime">
          {saved.length ? <>Reports also go to {saved.join(", ")}. </> : ""}
          <button className="text-button accent-text sentence-link" onClick={onOpen} ref={opener} type="button">
            {saved.length ? "Change client emails" : "Email each report to a client"}
          </button>
        </p>
      )}
      {unsubscribed.length > 0 && (
        <p className="field-note client-recipients-unsubscribed">
          Unsubscribed: {unsubscribed.join(", ")}. They opted out from the report email, so reports won’t go to them
          even if you add them again.
        </p>
      )}
    </>
  );
}
