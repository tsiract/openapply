# Contributing to OpenApply

Thanks for helping. OpenApply is small on purpose: plain TypeScript on Node 22.13+, no build step beyond `tsc`, no native dependencies, and every feature tested against local fixtures rather than live sites.

## Setup

```bash
npm install
npx playwright install chromium
npm run typecheck
npm test
```

Tests never touch your real data: each test file points `OPENAPPLY_HOME` at a temp folder. CI runs the same steps on macOS and Linux for every pull request. Tests that need a TeX engine skip themselves when none is installed.

## Ground rules

- **Never submit without the user's approval.** `submit_application` only works with the one-time code from a fill, or an approval of that exact fill in the dashboard. Keep that gate intact in anything you add.
- **Never solve or bypass a CAPTCHA, login wall or bot check for the user.** Detect it, record it for review (`src/captchas.ts`) and stop, leaving the visible browser to the user. The phone PWA may relay the user's own clearing of a challenge, but nothing here forges a token, clicks a challenge or answers one on the user's behalf.
- **No invented facts.** Anything that writes resume or answer text goes through the truth and voice guards (`src/truth.ts`, `src/voice.ts`).
- **No personal data in the repo.** Use the fictional people and companies in `test/fixtures/` (Jane Doe, Acme, Globex). `node scripts/release-check.mjs` runs in CI.
- **Be polite to job boards.** Sources use the shared HTTP helper in `src/sources/http.ts` (timeouts, retries, backoff). Do not raise concurrency without a reason.

## Add a job source

A source turns one ATS's public job-board API into `NormalizedJob` rows.

1. Add the ATS name to the `Ats` union in `src/types.ts`.
2. Write `src/sources/<ats>.ts` exporting `fetchBoard(slug)` (one company's board) or `fetchFeed()` (a whole feed). Use `getJson`, `expectArray` and `mapSafe` from `./http.js` and the text helpers in `src/text.ts`; `src/sources/ashby.ts` is a good 30-line model. Job ids are `<ats>:<slug>:<id>`.
3. Register it in `BOARD_SOURCES` or `FEED_SOURCES` in `src/sources/index.ts`.
4. Save a real response as `test/fixtures/sources/<ats>.json` (trim it to a few jobs) and add a case to `test/sources.test.ts`.
5. Optional: add slugs to `data/boards.json` with `npx tsx scripts/seed-boards.ts`, and check one live board with `npx tsx scripts/live-sources.ts`.

## Add a form filler for a new ATS

An adapter knows one ATS's application form. The contract is `Adapter` in `src/apply/adapters/common.ts`:

| Method | Job |
|---|---|
| `matches(url)` | Whether this adapter drives a form URL |
| `applyUrl(job)` | The form's URL for a job (Lever adds `/apply`) |
| `discover(page)` | Every question on the form as `FormField[]`. Most adapters only pass a `ScanConfig` (selectors) to the shared scanner |
| `fill(page, field, value, files)` | Enter one answer or upload one file |
| `submit(page)` | Press the form's own submit button. Only ever called after the user's approval |
| `confirmSubmitted(page)` | True only on that ATS's real confirmation state |
| `submitRejected?(page)` | Optional: why the ATS refused a submission (a verification banner, say) |

Steps:

1. Copy `src/apply/adapters/lever.ts` (or `greenhouse.ts`) to `src/apply/adapters/<ats>.ts` and adjust its `ScanConfig` selectors and quirks.
2. Add its name to `AdapterName` and `NAMES` in `src/apply/detect.ts`, with a URL test, and to `ADAPTERS` in `src/apply/engine.ts`.
3. Save the form's HTML as `test/fixtures/ats/<ats>.html` (replace any real names) and add fill and blank-question cases to `test/apply.test.ts`; `OPENAPPLY_ADAPTER=<ats>` forces your adapter on the local fixture.
4. Try it on a real form with a fictional profile: `npx tsx scripts/live-fill.ts <applyUrl>`. It fills and never submits.

## Pull requests

Keep them focused, with tests. Describe what a user sees change, and anything that touches the approval gate, the guards or the data folder.
