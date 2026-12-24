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
  (`server/extract-ui-strings.js`). The file is not committed: `npm install`,
  `npm run build` and `npm test` generate it, so the list always matches the
  code that ships. Run `npm run ui:strings` to refresh it by hand.
- **Where translations come from**: once a day (the first scheduled run
  after midnight UTC, continued on the 15-minute runs until that day's set is
  done) a task translates every listed string that has no translation yet,
  with the same Anthropic key as report translations
  (`AI_VISIBILITY_ANTHROPIC_API_KEY`), on `claude-sonnet-5-6`
  (`AI_TRANSLATION_MODEL` overrides it), at most 360 strings per language and
  600 in all per run. Translations are stored in R2
  (`ui-translations/<lang>.json`, served at `/api/ui-translations/<lang>`), and
  `ui-translations/run.json` records whether today's set is done, so a day's
  deploys are translated together the next morning instead of after each
  deploy. Until then a new string shows in English. When a string leaves the
  app, its translation moves to `ui-translations/retired/<lang>.json` for 180
  days, so a string that comes back costs nothing. The task may spend at most
  $2 a day (`AI_TRANSLATION_DAILY_USD`, never more than the daily AI ceiling)
  and picks up the next day when that is used. A batch the model answers
  badly is retried in batches of 10, then one string at a time; a string that
  fails three times rests for 7 days (`ui-translations/failures.json`). An
  overloaded or failed provider answer costs nothing and is simply tried on
  the next run. A native speaker can override any line by committing
  `public/i18n/<lang>.json` (`{"English": "Translation"}`), which wins and is
  never re-translated.
- **In the page** (`src/lib/ui-language.js`): after React renders, a
  MutationObserver swaps each text node and `placeholder`, `aria-label`,
  `title` and `alt` that exactly matches a listed string. Customer data
  (URLs, evidence, code, anything inside `code`, `pre`, `textarea` or
  `translate="no"`) is never in the list, so it stays as it is.
- Reports open in the app's language too when the plan includes report
  translation.
