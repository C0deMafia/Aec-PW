# CLAUDE.md

Guidance for AI coding agents working in this repository. Human contributors: see `CONTRIBUTING.md`.

## Project

LifeBridge turns messy input (text in any language, voice, photos, PDFs) into a verified Action Card using Gemini. Product: `docs/PRD.md`; technical source of truth: `docs/TRD.md`; documentation rules: `docs/AGENT.md`.

## Before you finish any change

1. `npm run check` must pass (format, lint, both type checks, tests with coverage gates 99/99/98/99).
2. Never add `eslint-disable`, weaken a rule, or lower a coverage gate to get green — refactor instead.
3. Add or update tests for every behaviour change.

## Conventions

- Layers: `src/domain` (pure) → `src/services` (I/O) → `src/routes`/`src/middleware`/`src/staticSite.ts` (HTTP) → `src/server.ts`/`src/worker.ts` (runtimes, shared `src/bootstrap.ts`). Browser: `public/js/app` (controllers), `public/js/render` (pure DOM), `public/js/landing`.
- Functions ≤ 50 lines, complexity ≤ 8, early returns, braces always, no nested ternaries, named constants instead of magic numbers.
- One-line TSDoc/JSDoc on every export; one-line responsibility header per module.
- Dependencies are injected (`createApp(deps)`, `initWorkspace(doc, win)`); no hidden globals in browser modules.
- Server errors: `AppError` + `src/logger.ts` (never log Intake content). Browser: no `console`; fallbacks are named and commented.

## Invariants (do not break)

- Phone numbers come only from `src/domain/contacts.ts`; model output is rendered with `textContent` only.
- CSP in `src/middleware/security.ts` and `public/_headers` stay identical (tested).
- The zod schema in `src/domain/schema.ts` is the single source for request/model validation and the Gemini response schema.
- `/api/config` is the browser's source for the emergency directory and upload limits.
- GitHub keeps a single `main` branch; deploy with `npm run cf:deploy`.
