const ART = {
  report: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <circle className="ev-track" cx="16" cy="17" r="8" />
      <circle className="ev-ring" cx="16" cy="17" pathLength="100" r="8" strokeDasharray="68 100" />
      <rect className="ev-ink" height="4" rx="2" width="34" x="30" y="11" />
      <rect className="ev-soft" height="3" rx="1.5" width="22" x="30" y="19" />
      <path className="ev-rule" d="M1 31.5h86" />
      <circle className="ev-bad" cx="10" cy="38" r="2.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="44" x="16" y="36.5" />
      <circle className="ev-warn" cx="10" cy="45.5" r="2.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="36" x="16" y="44" />
      <circle className="ev-warn" cx="10" cy="53" r="2.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="40" x="16" y="51.5" />
    </>
  ),
  site: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <circle className="ev-good" cx="11" cy="16" r="3" />
      <rect className="ev-ink" height="4" rx="2" width="30" x="19" y="11" />
      <rect className="ev-soft" height="3" rx="1.5" width="20" x="19" y="18.5" />
      <polyline className="ev-line" points="56,21 62,17 67,19 73,13 79,14" />
      <path className="ev-rule" d="M1 31.5h86" />
      <circle className="ev-off" cx="11" cy="45" r="3" />
      <rect className="ev-soft" height="4" rx="2" width="26" x="19" y="40" />
      <rect className="ev-soft" height="3" rx="1.5" width="16" x="19" y="47.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="18" x="61" y="44" />
    </>
  ),
  client: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <circle className="ev-tint" cx="15" cy="16" r="7" />
      <rect className="ev-ink" height="4" rx="2" width="26" x="27" y="10" />
      <rect className="ev-soft" height="3" rx="1.5" width="18" x="27" y="18" />
      <rect className="ev-tint" height="9" rx="4.5" width="20" x="60" y="11.5" />
      <rect className="ev-tint" height="14" rx="3" width="20" x="8" y="36" />
      <rect className="ev-tint" height="14" rx="3" width="20" x="34" y="36" />
      <rect className="ev-tint" height="14" rx="3" width="20" x="60" y="36" />
      <rect className="ev-ink" height="3" rx="1.5" width="10" x="13" y="41.5" />
      <rect className="ev-ink" height="3" rx="1.5" width="10" x="39" y="41.5" />
      <rect className="ev-ink" height="3" rx="1.5" width="10" x="65" y="41.5" />
    </>
  ),
  key: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <rect className="ev-tint" height="9" rx="3" width="18" x="8" y="11.5" />
      <rect className="ev-ink" height="4" rx="2" width="40" x="31" y="14" />
      <path className="ev-rule" d="M1 31.5h86" />
      <circle className="ev-key" cx="13" cy="45" r="4" />
      <path className="ev-key" d="M17 45h8m-3 0v3" />
      <circle className="ev-ink" cx="33" cy="45" r="1.5" />
      <circle className="ev-ink" cx="38" cy="45" r="1.5" />
      <circle className="ev-ink" cx="43" cy="45" r="1.5" />
      <circle className="ev-ink" cx="48" cy="45" r="1.5" />
      <rect className="ev-button" height="11" rx="3" width="18" x="62" y="39.5" />
    </>
  ),
  fixed: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <circle className="ev-tint" cx="16" cy="17" r="8" />
      <path className="ev-key" d="M12.5 17.2l2.4 2.4 4.6-4.8" />
      <rect className="ev-ink" height="4" rx="2" width="34" x="30" y="11" />
      <rect className="ev-soft" height="3" rx="1.5" width="22" x="30" y="19" />
      <path className="ev-rule" d="M1 31.5h86" />
      <path className="ev-key" d="M7.5 38.2l2 2 3.5-3.6" />
      <rect className="ev-soft" height="3" rx="1.5" width="44" x="18" y="37" />
      <path className="ev-key" d="M7.5 46.2l2 2 3.5-3.6" />
      <rect className="ev-soft" height="3" rx="1.5" width="36" x="18" y="45" />
      <circle className="ev-off" cx="10" cy="53.5" r="2.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="40" x="18" y="52" />
    </>
  ),
  team: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <circle className="ev-tint" cx="14" cy="16" r="6" />
      <rect className="ev-ink" height="4" rx="2" width="28" x="26" y="11" />
      <rect className="ev-soft" height="3" rx="1.5" width="20" x="26" y="18.5" />
      <rect className="ev-tint" height="9" rx="4.5" width="18" x="62" y="11.5" />
      <path className="ev-rule" d="M1 31.5h86" />
      <circle className="ev-off" cx="14" cy="45" r="6" />
      <path className="ev-key" d="M14 42v6m-3-3h6" />
      <rect className="ev-soft" height="4" rx="2" width="24" x="26" y="40" />
      <rect className="ev-soft" height="3" rx="1.5" width="16" x="26" y="47.5" />
      <rect className="ev-button" height="11" rx="3" width="18" x="62" y="39.5" />
    </>
  ),
  passkey: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <circle className="ev-tint" cx="44" cy="17" r="10" />
      <circle className="ev-key" cx="44" cy="14.5" r="3" />
      <path className="ev-key" d="M38.5 23a5.5 5.5 0 0 1 11 0" />
      <rect className="ev-ink" height="4" rx="2" width="36" x="26" y="33" />
      <rect className="ev-soft" height="3" rx="1.5" width="28" x="30" y="40.5" />
      <rect className="ev-button" height="9" rx="3" width="28" x="30" y="47" />
    </>
  ),
  invoice: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <rect className="ev-ink" height="4" rx="2" width="24" x="8" y="10" />
      <rect className="ev-soft" height="3" rx="1.5" width="16" x="8" y="17.5" />
      <rect className="ev-paid" height="9" rx="4.5" width="20" x="60" y="9.5" />
      <path className="ev-rule" d="M1 31.5h86" />
      <rect className="ev-soft" height="3" rx="1.5" width="30" x="8" y="38" />
      <rect className="ev-ink" height="3" rx="1.5" width="16" x="64" y="38" />
      <rect className="ev-soft" height="3" rx="1.5" width="24" x="8" y="46" />
      <rect className="ev-ink" height="3" rx="1.5" width="12" x="68" y="46" />
    </>
  ),
  webhook: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <rect className="ev-tint" height="12" rx="3" width="12" x="8" y="9" />
      <rect className="ev-ink" height="4" rx="2" width="26" x="25" y="10" />
      <rect className="ev-soft" height="3" rx="1.5" width="12" x="55" y="10.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="40" x="25" y="17.5" />
      <rect className="ev-bad" height="24" rx="1" width="2" x="25" y="27" />
      <rect className="ev-ink" height="4" rx="2" width="30" x="31" y="28" />
      <rect className="ev-soft" height="3" rx="1.5" width="44" x="31" y="35.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="36" x="31" y="42" />
      <rect className="ev-soft" height="3" rx="1.5" width="20" x="31" y="48" />
    </>
  ),
  answers: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <circle className="ev-tint" cx="14" cy="15" r="6" />
      <path className="ev-key" d="M14 11.5v7m-3.5-3.5h7" />
      <rect className="ev-ink" height="4" rx="2" width="40" x="26" y="10" />
      <rect className="ev-soft" height="3" rx="1.5" width="30" x="26" y="17.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="70" x="8" y="28" />
      <rect className="ev-soft" height="3" rx="1.5" width="56" x="8" y="35" />
      <rect className="ev-tint" height="9" rx="4.5" width="22" x="8" y="44" />
      <circle className="ev-good" cx="13.5" cy="48.5" r="2" />
      <rect className="ev-button" height="9" rx="4.5" width="18" x="34" y="44" />
      <rect className="ev-button" height="9" rx="4.5" width="22" x="56" y="44" />
    </>
  ),
  "first-check": (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <rect className="ev-ink" height="4" rx="2" width="28" x="8" y="9" />
      <rect className="ev-soft" height="3" rx="1.5" width="18" x="8" y="16.5" />
      <path className="ev-rule" d="M8 51.5h72" />
      <path className="ev-dash" d="M17 42.5h63" />
      <rect className="ev-tint" height="9" rx="4.5" width="28" x="8" y="27" />
      <circle className="ev-mark" cx="13" cy="42.5" r="3.5" />
      <path className="ev-rule" d="M13 36v2.5" />
    </>
  ),
  files: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <rect className="ev-tint" height="18" rx="2" width="14" x="8" y="9" />
      <rect className="ev-ink" height="4" rx="2" width="30" x="27" y="12" />
      <rect className="ev-soft" height="3" rx="1.5" width="20" x="27" y="19.5" />
      <path className="ev-rule" d="M1 34.5h86" />
      <path className="ev-check" d="M8 43.5l2.5 2.5 4.5-4.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="40" x="20" y="42.5" />
      <path className="ev-check" d="M8 51.5l2.5 2.5 4.5-4.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="32" x="20" y="50.5" />
    </>
  ),
  proposal: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <rect className="ev-ink" height="4" rx="2" width="32" x="8" y="10" />
      <rect className="ev-soft" height="3" rx="1.5" width="22" x="8" y="17.5" />
      <rect className="ev-ink" height="6" rx="2" width="18" x="62" y="10" />
      <path className="ev-rule" d="M1 31.5h86" />
      <rect className="ev-soft" height="3" rx="1.5" width="44" x="8" y="38" />
      <rect className="ev-soft" height="3" rx="1.5" width="36" x="8" y="45" />
      <rect className="ev-tint" height="11" rx="3" width="20" x="60" y="39.5" />
    </>
  ),
  activity: (
    <>
      <rect className="ev-card" height="58" rx="6" width="86" x="1" y="1" />
      <path className="ev-rule" d="M13 14v34" />
      <circle className="ev-mark" cx="13" cy="14" r="3" />
      <circle className="ev-off" cx="13" cy="31" r="3" />
      <circle className="ev-off" cx="13" cy="48" r="3" />
      <rect className="ev-ink" height="4" rx="2" width="36" x="22" y="12" />
      <rect className="ev-soft" height="3" rx="1.5" width="14" x="64" y="12.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="44" x="22" y="29.5" />
      <rect className="ev-soft" height="3" rx="1.5" width="30" x="22" y="46.5" />
    </>
  )
};

/** @typedef {"report" | "site" | "client" | "key" | "team" | "passkey" | "invoice" | "webhook" | "answers"
 *   | "first-check" | "files" | "proposal" | "activity" | "fixed"} EmptyArtKind */

/** @param {{ kind: EmptyArtKind }} props
 * A picture of the product surface an empty list fills with, in the app's own shapes: a report card with its score
 * ring and ranked problems, a site row with its trend, a client card, an API key, a teammate row with its role, a
 * passkey prompt, an invoice row, a chat alert, an AI answer with brand chips, a site chart waiting on its first
 * check, a fix pack's files, a priced proposal, a dated activity log or a problem list with its fixes ticked off. EmptyState draws it from its art prop.
 */
export default function EmptyArt({ kind }) {
  return (
    <svg className="app-empty-art" data-kind={kind} focusable="false" viewBox="0 0 88 60">
      {ART[kind]}
    </svg>
  );
}
