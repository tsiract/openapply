---
name: "add-job-source"
description: "Probe a job site's public API/search and add it to OpenApply as a board or feed source. Invoke when asked to add a company/site/ATS, study a site's API or search, or wire a new job source."
---

# Add a job source to OpenApply

OpenApply pulls jobs from two kinds of source, both fetched as **public JSON over HTTP** (never HTML scraping
behind a login or bot-check):

- **Board sources** — one company per slug on a shared ATS (`greenhouse`, `lever`, `ashby`, `workable`,
  `smartrecruiters`, `recruitee`, `workday`). Registered in `BOARD_SOURCES`.
- **Feed sources** — a slug-less aggregator returning all its postings at once (`remoteok`, `remotive`,
  `arbeitnow`, `hn`, `himalayas`, `jobicy`). Registered in `FEED_SOURCES`.

Use this skill to (a) **discover** which API a site exposes, (b) **add** it through the zero-code path when it is a
known ATS, or (c) **implement** a new source module when it is a new ATS — and then verify it.

## 1. Identify the site's job API

Start from the employer's careers page and look for the ATS signature in the markup or its network calls. Known
public endpoints to probe (`<slug>` = the company's board id on that ATS):

| ATS | Probe URL | Shape |
| --- | --- | --- |
| greenhouse | `https://boards-api.greenhouse.io/v1/boards/<slug>/jobs?content=true` | `{ jobs: [...] }` |
| lever | `https://api.lever.co/v0/postings/<slug>?mode=json` | `[...]` |
| ashby | `https://api.ashbyhq.com/posting-api/job-board/<slug>` | `{ jobs: [...] }` |
| workable | `https://apply.workable.com/api/v1/widget/accounts/<slug>` | `{ jobs: [...] }` |
| smartrecruiters | `https://api.smartrecruiters.com/v1/companies/<slug>/postings` | `{ content: [...], totalFound }` |
| recruitee | `https://<slug>.recruitee.com/api/offers/` | `{ offers: [...] }` |
| workday | the career site's own `.../wday/cxs/<tenant>/<site>/jobs` CXS endpoint (needs the full site URL, not a name) | `{ jobPostings: [...] }` |

Hints to look for in a page's source or its XHR/fetch calls: `boards.greenhouse.io`, `jobs.lever.co`,
`jobs.ashbyhq.com`, `apply.workable.com`, `<x>.recruitee.com`, `jobs.smartrecruiters.com`,
`*.myworkdayjobs.com`. A company may also embed its board (`boards.greenhouse.io/embed/job_board?for=<slug>`).

`scripts/seed-boards.ts` shows the exact probe for each ATS and how slugs are derived from a company name;
`scripts/live-sources.ts` fires one live call per source to confirm they still work. Run
`npx tsx scripts/live-sources.ts` to sanity-check connectivity before and after a change.

## 2. Known ATS → add it, no code

If the signature matches a supported ATS, you only add the **board** (a `{ ats, slug }` pair); no source code changes.

- Preferred: call the MCP tool **`discover_company`** (title "Discover company board"). Pass the company **name**, or a
  full `myworkdayjobs.com` career-site URL for a Workday employer. It probes every board ATS, `addUserBoards()` any
  live hits, and syncs them immediately. See `src/discover.ts`.
- Manual fallback: add `{ "slug": "<slug>", "company": "<Name>" }` under the right ATS key in
  `~/.openapply/boards.json` (same shape as the bundled `data/boards.json`). `loadBoards()` merges the bundled file
  with the user's, deduped by `ats:slug`, the user's company name winning.

Adding the same company again is harmless (deduped). Confirm with a search or `index_stats`.

## 3. New ATS → implement a source module

Add a module under `src/sources/` and wire it up:

1. **`src/sources/<ats>.ts`** exporting either
   ```ts
   export async function fetchBoard(slug: string): Promise<NormalizedJob[]>; // throws NotFoundError on 404
   ```
   or, for a slug-less aggregator,
   ```ts
   export async function fetchFeed(): Promise<NormalizedJob[]>;
   ```
2. **`src/sources/index.ts`** — import it and register it in `BOARD_SOURCES` or `FEED_SOURCES`. A slug-based board is
   only ever crawled if `<ats>` is a key of `BOARD_SOURCES` (see `readBoardsFile`), so this step is required for boards.
3. **`src/types.ts`** — add the name to the `Ats` union.
4. If the source has its own per-posting detail endpoint, teach `src/details.ts` `fetchFullDescription()` so lazy
   hydration still works.

### Conventions every source must follow

- Use the shared helpers in `src/sources/http.ts`: `getJson<T>()` (timeout + backoff on 429/5xx, `NotFoundError` on
  404), `expectArray()`, `mapSafe()` (skip a garbage posting instead of failing the board), `str()`.
- Use the text helpers in `src/text.ts`: `htmlToText()` / `htmlSnippet()`, `decodeEntities()`, `detectRemote()`,
  `parseSalary()` / `salaryFromHtml()` / `salaryProps()`, `toIso()`.
- Return `NormalizedJob[]` (see `src/types.ts`). Non-negotiables:
  - `id` must be stable and globally unique: **`${ats}:${slug}:${nativeId}`**.
  - `ats` and `boardSlug` set to the source's own names; for a feed, `boardSlug` is the feed name.
  - `company`, `title`, `url`, `applyUrl` non-empty and starting with `http`; `remote` a boolean.
  - `description` plain text. If it is a stub or was cut short, set `descriptionComplete: false` (or `markTruncated()`
    for a paged list) so sync does not mistake a short page for the whole board and close live jobs.
- Be polite: one host, reasonable concurrency, no per-posting N+1 fetches at sync time (hydrate on demand instead).

## 4. Verify

1. Add a captured response as a fixture in `test/fixtures/sources/<ats>.json`.
2. Add a test mirroring `test/sources.test.ts`: mock `globalThis.fetch` to route the fixture, then assert the row
   contract with its `sane(jobs, ats, slug)` helper (id prefix, `ats`, `boardSlug`, non-empty `title/company/url/
   applyUrl`, boolean `remote`).
3. Run `npm run typecheck` and the source tests, e.g.
   `npx tsx --test test/sources.test.ts test/http.test.ts`.
4. Optionally hit the live endpoint once with `npx tsx scripts/live-sources.ts`.

## Guardrails

- **Public JSON only.** Never scrape a page that is behind a login wall or a bot/CAPTCHA check, and never solve or
  bypass one (`CONTRIBUTING.md`, `README.md`). If a site's jobs are only reachable that way, report it as unsupported.
- Respect the host: honor `Retry-After`, back off on 429, and do not raise concurrency just to go faster.
- Keep the change minimal and in the existing style; do not add a new abstraction for a single source.

## Domain note: firstseen.eu

`firstseen.eu` is not a new source: it reads the **same Greenhouse/Lever/Ashby boards** OpenApply already crawls
(1,618 employers, EU/EEA + CH/NO/IS), and its value-add is **derived tags** (visa sponsorship, seniority, posting
language, EU location) computed from the posting text. In OpenApply those derivations live in **`src/eu.ts`**
(`isEuLocation`, `seniorityLevel`, `visaSponsorship`, `postingLanguage`, `euTags`) and surface as the **"EU / EEA"**
search filter and per-row tag chips. To cover a "firstseen-like" site, prefer adding its raw ATS boards (Section 2)
and deriving tags — not building a parallel scraper.
