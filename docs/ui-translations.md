# App in eighteen languages

The whole app (landing page, sign-in, dashboard, reports, billing) shows in
English, Español, Deutsch, Français, Português, Italiano, Nederlands, 日本語,
हिन्दी, Polski, Svenska, Türkçe, Bahasa Indonesia, 한국어, 简体中文, العربية, עברית, فارسی or اردو,
the same languages as translated reports. Arabic, Hebrew, Persian and Urdu turn
the page right to left (`dir="rtl"` on `<html>`, and on the report when only the
report is in one of them). `e2e/right-to-left.spec.mjs` checks the mirrored
layout and saves a screenshot of each.

## How it works

- **Which language**: `?lang=xx`, else the visitor's last pick (the
  language menu in the footer and the app sidebar, saved in localStorage),
  else the browser's language if it is one of these, else English.
- **What gets translated**: `shared/ui-strings.json`, every visible string in
  `src/` plus plan and nav text, extracted by `npm run ui:strings`
  (`server/extract-ui-strings.js`). A test fails if the list is out of date,
  so run that after changing UI text and commit the file.
- **Where translations come from**: a scheduled task (every 15 minutes)
  translates every listed string that has no translation yet, with the same
  Anthropic key as report translations (`AI_VISIBILITY_ANTHROPIC_API_KEY`),
  at most 360 strings per language per run, and stores them in R2
  (`ui-translations/<lang>.json`, served at `/api/ui-translations/<lang>`).
  The first full set (about 1,550 strings per language, 17 languages) takes about an hour
  and costs a few dollars once; after that only new strings are sent, and
  nothing is called when nothing is missing. A native speaker can override
  any line by committing `public/i18n/<lang>.json` (`{"English": "Translation"}`),
  which wins and is never re-translated.
- **In the page** (`src/lib/ui-language.js`): after React renders, a
  MutationObserver swaps each text node and `placeholder`, `aria-label`,
  `title` and `alt` that exactly matches a listed string. Customer data
  (URLs, evidence, code, anything inside `code`, `pre`, `textarea` or
  `translate="no"`) is never in the list, so it stays as it is.
- Reports open in the app's language too when the plan includes report
  translation.
