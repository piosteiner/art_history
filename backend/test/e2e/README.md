# End-to-end tests (admin panel)

Real browser (headless Chromium via Playwright) against a real server and database — the scripts from development
turned into permanent tests.

```bash
cd backend
npm run test:e2e              # all specs (~3 min, two workers)
E2E_WORKERS=1 npm run test:e2e  # one after another (~4 min)
npx playwright test history   # one spec file
npx playwright show-trace test/e2e/.results/<…>/trace.zip   # what the browser saw in a failed test
```

- **Isolated:** each worker has its own shard (`env.js`): database `arthistory_test` + server :3006, `arthistory_test_1` +
  :3021 (`arthistory_test_2` + :3022 for a third; 3008 and 3009 belong to other projects since 2026-11-13) — created once with `db/setup.sh <name>`, reset before every run
  (`reset.sql`) and filled from the frozen sample `fixtures/content/` (not the live `content/` snapshot); two users with
  passwords generated per run (stored in the OS temp dir, never in the repo). Dev (`arthistory_dev`, :3011) and
  production are never touched. The fixture server (:3026 — :3007 and :3017 belong to other projects since 2026-11-10 and 2026-12-24) is shared. Use `API` / `BASE` from `helpers.js` — never a port.
- **Offline:** OpenStreetMap tiles are intercepted and answered with a blank image.
- **deploy.sh runs them** before migrating/reloading production; a failure stops the deploy
  (`deploy.sh --skip-tests` for emergencies only).
- Spec files run side by side (two workers); the tests of one file in order, on one shard. Which files share a shard
  changes from run to run — each spec still cleans up its own entries.

| Spec | Covers |
|---|---|
| `auth` | redirects, wrong password, logout, cross-site posts, WebSocket origin/session checks |
| `entities` | create/validate/publish/delete, protected deletes, reverse relationships, typo-tolerant pickers |
| `search` | typo tolerance, alternative names, stemming, relationships, literal `%` |
| `history` | conflicts kept, restore version, word-level merge, restoring a deletion with its id, stale previews, diffs |
| `provenance-methods` | the methods of migration 120 (find, partage, spoils of war, in lieu) in the step form and API; historical currencies |
| `web-page-check` | artworks without a web page on the Quality page, gone once set (124) |
| `changelog` | changelog entry from "Kind: text" lines, draft vs published, API + kind filter + RSS; roadmap columns, done → today's changelog entry linked, drag order, link kept on re-save (118); drafts autosaved and restored, bullets edited in place, delete (confirmed) + restore with the old id, older version restored, roadmap item restored (119) |
| `pages` | a CMS page: images uploaded by name and embedded (![[…]]), preview, publish, API HTML + contents, image by name/ETag, delete, history (114) |
| `as-of` | an entry as of a moment (fields, relationships, provenance), changes since, versions, deleted entries (089) |
| `search-text` | full-text search: stems (EN/DE/FR), accents, phrases, exclusions, provenance steps, escaped highlights (087) |
| `network` | shortest path, holders in a window, shared hands with depth and current holders (088) |
| `colbase` | ColBase on Enrich: the work's record (not a photograph of it) gives web page, heritage designation (relationship, cited) and CC BY image (166) |
| `spatial` | travel distance, encounters (same place / within km), clusters by zoom; prices: exclusion constraint, null value, currency codes (090/091) |
| `family` | kind of family tie in the relationship form (only the chosen type's kinds, "Ended" for marriages), refused on the wrong type (composite FK / CHECK), entry label "adopted heir of", `/v1/family` people, generations, gaps (261) |
| `sound-alike` | names that sound alike as possible duplicates, candidate pairs, live check, quality page (092/093) |
| `editor-scopes` | row-level security: a scoped account writes only its collection's artworks and their provenance, admin message (094) |
| `live` | presence, drafts of new entries, co-editing convergence, publish, offline merge across a restart, discard, rebase |
| `editor` | Markdown shortcuts/styling/preview (escaping), map picker (Referer, click, polygon) |

**Logged in once per run.** `global-setup.js` logs `tester` and `tester2` in and stores the sessions; the `userA` / `userB`
fixtures start every test in a fresh browser context with them (no login form per test). A test that logs out must
use `login(browser, user)` from `helpers.js` — logging out ends a session, and the shared one is used by every other test.
A fresh context starts on a blank page: open the page you need first (`await userA.goto('/')`).

## In deploys: a log, one retry, flaky tests listed
`deploy.sh` writes the whole test output to `logs/deploy-<time>.log` (the newest 20 kept) and, on failure, names the
failed tests. It runs the e2e tests with `E2E_RETRIES=1`: a test that fails and then passes is reported as **flaky** —
the deploy goes on, but the test is listed and should be fixed; a test that fails twice stops the deploy. A plain
`npm run test:e2e` has no retries, so every failure shows.
