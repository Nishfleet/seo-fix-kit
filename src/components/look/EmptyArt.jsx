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
  )
};

/** @param {{ kind: "report" | "site" | "client" | "key" | "fixed" }} props
 * A small picture of the product surface an empty list fills with, in the app's own shapes: a report card with its
 * score ring and ranked problems, a site row with its status dot and trend, a client card with its portal badge, an
 * API key with its endpoint. Shown as an EmptyState visual in place of the plain ghost (EmptyVisual).
 */
export default function EmptyArt({ kind }) {
  return (
    <svg className="app-empty-art" data-kind={kind} focusable="false" viewBox="0 0 88 60">
      {ART[kind]}
    </svg>
  );
}
