# QUALITY_AUDIT.md

## PURPOSE

Phase 1 of the code-quality pass: a measured audit of `src/`, `public/js/` and `tests/` against a stricter rule set, ranked by expected effect on an automated "Code Quality" score. No code was changed in this phase. Phases 2–5 (lint tightening, refactors, tooling, verification) act on this list.

## METHOD

- Dry run of ESLint with `typescript-eslint` `strictTypeChecked` + `stylisticTypeChecked` (type-aware, `projectService`) on `src/` and `tests/`, plus the proposed size rules on all code: `curly: all`, `complexity: 8`, `max-lines-per-function: 50`, `max-statements: 20`, `max-nested-callbacks: 3`, `no-magic-numbers` (ignoring -1, 0, 1, 2), `prefer-template`, `no-nested-ternary`, `switch-exhaustiveness-check`, `explicit-module-boundary-types`.
- Scan of `catch` blocks and of exported symbols without a doc comment.
- Baseline (current config): `npm run check` passes — 894 tests, coverage 99.95 % statements / 99.55 % branches / 100 % functions / 100 % lines.

## BASELINE NUMBERS (before)

| Metric | Value |
|---|---|
| Violations under the stricter rule set | 1,017 in 91 files |
| — in `tests/` | 640 (445 are `no-magic-numbers`: literal expected values in assertions) |
| — in `src/` | 186 (77 magic numbers, 55 braceless `if`, 54 other) |
| — in `public/js/` | 191 (132 braceless `if`, 8 magic numbers, 51 other) |
| Functions above complexity 8 (app code) | 7 (max 12: `public/js/app/sidebar.js` `handleShortcut`) |
| Functions above 50 lines (app code) | 1 (`src/services/gemini.ts` `createGeminiAnalyzer`, 61) |
| Exported symbols without a doc comment | 40 of 205 (36 are exported types/interfaces) |
| Silent `catch {}` blocks | 12 (all intentional fallbacks; none log or explain) |

## RANKED FINDINGS (app code first)

| # | File:line | Issue | Proposed fix |
|---|---|---|---|
| 1 | `eslint.config.js` | Lint is not type-aware (`configs.strict`). | Use `strictTypeChecked` + `stylisticTypeChecked` with `projectService` for `src/` and `tests/`; `disableTypeChecked` for config files. |
| 2 | `src/domain/schema.ts:44,65` | Deprecated zod option `message` (zod 4 uses `error`). | Replace with `{ error: '…' }`. |
| 3 | all app code (187 sites) | `curly: multi-line` allows braceless single-line `if`. | `curly: ['error', 'all']`, auto-fixable. |
| 4 | `public/js/app/sidebar.js:173` `handleShortcut` (12), `public/js/app/api.js:140` `describeFailure` (11), `src/domain/text.ts:56` `containsEvidence` (11), `public/js/app/router.js:57` `isInternalLink` (10), `src/services/gemini.ts:64,118` (9) | Cyclomatic complexity above 8. | Split into named predicate/helper functions with early returns. |
| 5 | `src/services/gemini.ts:152` `createGeminiAnalyzer` (61 lines); `src/app.ts:45` `createApp` (22 statements) | Function length / statement count. | Extract config builders to module level; extract API router wiring into `apiRouter(deps)`. |
| 6 | `src/domain/schema.ts:31`, `src/domain/actionCard.ts:106`, `public/js/app/api.js:149`, `public/js/render/views.js:195` | Nested ternaries. | Lookup map or small function with early returns. |
| 7 | `src/domain/fileSniff.ts` (30), `src/config.ts` (14), `src/domain/schema.ts` (13), `src/services/analyze.ts` (4), others | Magic numbers. | Named constants: magic-byte signatures as named byte arrays; env limits as `LIMITS` object; HTTP statuses as named sets. |
| 8 | `src/domain/verify.ts:98,136,144`, `src/domain/schema.ts:145–153`, `src/services/prompt.ts:44,128` | Numbers interpolated into template strings (type-aware `restrict-template-expressions`). | `String(n)` / explicit formatting helpers. |
| 9 | `src/logger.ts:34–37`, `src/server.ts:27–28`, `src/staticSite.ts:43,58` | Void expression returned from arrow/early return (`no-confusing-void-expression`). | Braced bodies; `next(); return;`. |
| 10 | `src/config.ts:52`, `src/staticSite.ts:20` | `prefer-nullish-coalescing`, `prefer-string-starts-ends-with`. | `??`, `.endsWith('.woff2')`. |
| 11 | `src/middleware/errorHandler.ts:24` | Unused `_next` flagged by type-aware rule. | Keep the 4-arg signature (Express needs it) via `argsIgnorePattern: '^_'` in the type-aware rule set. |
| 12 | 12 × `catch {}` (`edgeRateLimit.ts:57`, `gemini.ts:53,100`, `public/js/app/*.js`, `safe.js:65`, `clouds.js:109`) | Silent catches; intent only clear from surrounding code. | Name each fallback (`catch { return FALLBACK }` with a comment stating why it is safe), or log through the structured logger on the server. |
| 13 | 40 exported symbols (mostly types in `schema.ts`, `logger.ts`, `verify.ts`) | No doc comment. | One-line TSDoc on every export. |
| 14 | `tests/**` (640) | Magic numbers / long `describe` callbacks / `require-await` / unsafe member access on `res.body`. | Tests: keep `no-magic-numbers` and `max-lines-per-function` off (literal expectations are clearer), `max-lines: 500`; fix the type-aware findings (typed response bodies, no `async` without `await`). |
| 15 | repo | No pre-commit hook; no CONTRIBUTING / CHANGELOG / CLAUDE.md. | husky + lint-staged; add the three documents. |

## DECISIONS TO CONFIRM BEFORE PHASE 2

- `no-magic-numbers` applies to app code only; tests keep literal expected values (446 violations would otherwise be replaced by constants that make assertions harder to read).
- `complexity: 8`, `max-lines-per-function: 50`, `max-statements: 20` apply to app code; tests get `max-lines: 500`.
- The repository must keep a single `main` branch on GitHub (PromptWars rule), so work happens in local commits on `main` (or a local branch merged before pushing), not a pushed `quality-pass` branch.

## AFTER (Phase 5)

| Metric | Before | After |
|---|---|---|
| ESLint errors under the strict rule set (`eslint.config.js`) | 1,017 | 0 |
| Max cyclomatic complexity (app code) | 12 | ≤ 8 (enforced) |
| Longest function (app code) | 61 lines | ≤ 50 lines (enforced) |
| Magic numbers (app code) | 85 | 0 (enforced) |
| Braceless `if` statements | 213 | 0 (enforced, `curly: all`) |
| Exported symbols without a doc comment | 40 | 0 of 208 |
| Type-aware lint (`strictTypeChecked` + `stylisticTypeChecked`) | off | on for `src/` and `tests/` |
| Silent `catch` blocks without explanation | 12 | 0 (each logs, rethrows, or is a named fallback) |
| Tests / coverage | 894 · 99.95 % stmts, 99.55 % branches | 901 · 99.7 % stmts, 99.05 % branches (gates 99/99/98/99) |
| Git hooks | none | husky + lint-staged (pre-commit), typecheck (pre-push) |

Behaviour fixes made during the pass (each with tests): identical concurrent requests share one Gemini call that is cancelled only when every waiting client has disconnected; phone/dosage guard messages count each removed item; the action list is capped correctly; the emergency fallback card has its own heading id; attachment read failures and voice-note failures show accurate messages; failed edge limiters, live checks and model failovers are logged.
