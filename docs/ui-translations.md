# App in eight languages

The whole app (landing page, sign-in, dashboard, reports, billing) shows in
English, Español, Deutsch, Français, Português, Italiano, Nederlands, 日本語
or हिन्दी, the same languages as translated reports.

## How it works

- **Which language**: `?lang=xx`, else the visitor's last pick (the
  language menu in the footer and the app sidebar, saved in localStorage),
  else the browser's language if it is one of the eight, else English.
- **What gets translated**: `shared/ui-strings.json`, every visible string in
  `src/` plus plan and nav text, extracted by `npm run ui:strings`
  (`server/extract-ui-strings.js`). A test fails if the list is out of date,
  so run that after changing UI text and commit the file.
- **Where translations come from**: `public/i18n/<lang>.json` (committed,
  served as static files), then `/api/ui-translations/<lang>` (R2
  `ui-translations/<lang>.json`) for strings added since. A scheduled task
  (every 15 minutes) translates any string missing from both with the same
  Anthropic key as report translations (`AI_VISIBILITY_ANTHROPIC_API_KEY`),
  at most 360 strings per language per run. Nothing is called when nothing is
  missing.
- **In the page** (`src/lib/ui-language.js`): after React renders, a
  MutationObserver swaps each text node and `placeholder`, `aria-label`,
  `title` and `alt` that exactly matches a listed string. Customer data
  (URLs, evidence, code, anything inside `code`, `pre`, `textarea` or
  `translate="no"`) is never in the list, so it stays as it is.
- Reports open in the app's language too when the plan includes report
  translation.
