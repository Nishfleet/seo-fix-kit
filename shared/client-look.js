export const CLIENT_LOOK_SCRIPT = `<script nonce="__SFK_NONCE__">try{if(window.localStorage.getItem("seofixkit-look")==="new")document.documentElement.dataset.look="new"}catch(e){}</script>`;

const N = ':root[data-look="new"]';

export const CLIENT_LOOK_CSS = `<style>
  ${N} { --ink: #1a2b42; --muted: #45566d; --line: #dbe2eb; --soft: #f5f7fa; background: #fff; font-size: 14px; }
  ${N} body { -webkit-font-smoothing: antialiased; }
  ${N} a { font-weight: 600; }
  ${N} button { border-radius: 6px; font-size: 14px; font-weight: 600; min-height: 36px; padding: 0 14px; }
  ${N} input, ${N} textarea { font-size: 14px; }
  ${N} .shell { margin: 0 auto; max-width: 960px; min-height: 100vh; padding: 24px 32px 64px; }
  ${N} .brand-header { border-bottom: 1px solid var(--line); gap: 12px; padding-bottom: 16px; }
  ${N} .brand-lockup { gap: 10px; }
  ${N} .brand-logo { border-radius: 6px; flex-basis: 32px; font-size: 13px; height: 32px; width: 32px; }
  ${N} .brand-lockup .brand-logo { color: #fff; display: inline-flex; font-size: 12px; font-weight: 600; margin: 0; }
  ${N} .brand-lockup strong { font-size: 15px; font-weight: 600; }
  ${N} .brand-lockup span { font-size: 12px; margin-top: 0; }
  ${N} .cover { gap: 24px; grid-template-columns: minmax(0, 1fr) auto; padding: 40px 0 24px; }
  ${N} .cover h1 { font-size: 32px; font-weight: 600; letter-spacing: -0.01em; line-height: 1.2; margin: 0 0 8px; }
  ${N} .cover p { font-size: 15px; line-height: 1.55; }
  ${N} .client-line { color: var(--muted) !important; font-weight: 500; margin-bottom: 8px !important; }
  ${N} .eyebrow { color: var(--muted) !important; font-size: 13px !important; font-weight: 500; letter-spacing: 0; margin: 0 0 6px !important; text-transform: none; }
  ${N} .score-card { align-items: flex-end; background: none; border: 0; border-inline-start: 1px solid var(--line); border-radius: 0; color: var(--ink); justify-content: flex-start; min-height: 0; padding: 0 0 0 24px; text-align: end; }
  ${N} .score-card span, ${N} .score-card small { color: var(--muted); font-size: 13px; font-weight: 500; }
  ${N} .score-card strong { color: var(--brand); font-size: 48px; font-weight: 600; letter-spacing: -0.02em; line-height: 1; margin: 6px 0 0; }
  ${N} .meta-grid { border-top: 1px solid var(--line); gap: 0; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); margin: 0; }
  ${N} .metric { background: none; border: 0; border-inline-start: 1px solid var(--line); border-radius: 0; padding: 14px 16px; }
  ${N} .metric:first-child { border-inline-start: 0; padding-inline-start: 0; }
  ${N} .metric strong { font-size: 20px; font-weight: 600; overflow-wrap: anywhere; }
  ${N} .metric span { font-size: 13px; font-weight: 500; margin-top: 2px; }
  ${N} .section { padding: 28px 0; }
  ${N} .section-title { margin-bottom: 12px; }
  ${N} .section h2 { font-size: 20px; font-weight: 600; letter-spacing: -0.005em; }
  ${N} .section h3 { font-size: 15px; font-weight: 600; margin: 20px 0 8px; }
  ${N} .section p, ${N} .finding p, ${N} .repair-list p { font-size: 14px; line-height: 1.55; }
  ${N} .summary-note { border-inline-start-width: 2px; }
  ${N} .actions a { border-radius: 6px; font-size: 14px; min-height: 36px; padding: 0 12px; }
  ${N} .repair-list, ${N} .finding-list, ${N} .scope, ${N} .portal-list, ${N} .portal-fixes { border-top: 1px solid var(--line); gap: 0; padding-inline-start: 0; }
  ${N} .repair-list { list-style: none; }
  ${N} .repair-list li, ${N} .finding, ${N} .scope li, ${N} .portal-list li, ${N} .portal-fix { background: none; border: 0; border-bottom: 1px solid var(--line); border-radius: 0; padding: 14px 0; }
  ${N} :is(.repair-list, .finding-list, .scope, .portal-list, .portal-fixes) > :last-child { border-bottom: 0; }
  ${N} .repair-list strong, ${N} .finding strong, ${N} .scope strong { font-size: 14px; font-weight: 600; margin-bottom: 2px; }
  ${N} .repair-list span, ${N} .finding-meta, ${N} .scope span { font-size: 13px; font-weight: 400; margin-bottom: 4px; }
  ${N} .scope p, ${N} .repair-list p, ${N} .finding p { margin: 4px 0 0; }
  ${N} .finding h3 { font-size: 15px; margin: 0 0 4px; }
  ${N} .portal-list li { padding: 12px 0; }
  ${N} .portal-fix-head strong { font-size: 14px; font-weight: 600; }
  ${N} .portal-fix-actions summary { border-radius: 6px; font-size: 14px; font-weight: 600; min-height: 36px; padding: 0 14px; }
  ${N} .badge { background: var(--soft); border: 1px solid var(--line); color: var(--muted); font-size: 12px; font-weight: 500; padding: 2px 8px; text-transform: none; }
  ${N} th { font-size: 12px; font-weight: 500; text-transform: none; }
  ${N} th, ${N} td { padding: 10px 12px 10px 0; }
  ${N} .price strong { color: var(--ink); font-size: 32px; font-weight: 600; }
  ${N} .cta { border-radius: 6px; font-size: 14px; font-weight: 600; min-height: 40px; padding: 0 16px; }
  ${N} .notice { border: 1px solid var(--line); border-radius: 6px; padding: 12px 14px; }
  ${N} .portal-form, ${N} .password-form { max-width: 380px; }
  ${N} .password-form { background: none; border: 0; padding: 0; }
  ${N} .password-form .hint { font-size: 13px; margin-top: 8px; }
  ${N} .portal-form label, ${N} .password-form label { font-size: 14px; font-weight: 500; }
  ${N} .portal-form input, ${N} .password-form input, ${N} .intake-form input, ${N} .intake-form textarea, ${N} .portal-reject textarea { border-color: var(--line); border-radius: 6px; min-height: 40px; }
  ${N} .portal-form button { justify-self: start; }
  ${N} :is(input, textarea, button, a, summary):focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
  ${N} footer { font-size: 13px; }
  ${N} .brand-header + .section { border-top: 0; padding-top: 40px; }
  ${N} .source-note + :is(ul, ol), ${N} .impl-line + .source-note { margin-bottom: 12px; }
  ${N} form.section button { background: #fff; border: 1px solid var(--line); color: var(--ink); }
  @media (max-width: 640px) {
    ${N} .shell { padding: 16px 16px 48px; }
    ${N} .cover { grid-template-columns: 1fr; padding-top: 28px; }
    ${N} .cover h1 { font-size: 26px; }
    ${N} .score-card { align-items: flex-start; border-inline-start: 0; border-top: 1px solid var(--line); padding: 16px 0 0; text-align: start; }
    ${N} .meta-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    ${N} .metric { border-inline-start: 0; padding: 10px 0; }
  }
</style>`;
