# Changelog

All notable changes to LifeBridge. Dates are in UTC.

## 2026-12-06 — Code-quality pass

- Type-aware linting (`typescript-eslint` `strictTypeChecked` + `stylisticTypeChecked`), braces on every block, tighter size limits (complexity 8, 50-line functions, 20 statements), no magic numbers in application code.
- Refactors to satisfy the new rules: named constants, smaller functions, typed test helpers.
- Error handling: shared in-flight analyses are no longer cancelled by one disconnecting client; failed edge limiters, live checks and model failovers are logged; browser fallbacks are explicit.
- Accurate counts in the phone-number and dosage guard messages; action list capped correctly.
- Documentation on every exported symbol; `CONTRIBUTING.md`, `CHANGELOG.md`, `CLAUDE.md`; husky + lint-staged git hooks.

## 2026-12-03 — Verification and safety

- A contradicted live web check marks the card "needs review"; unsourced corroboration is inconclusive.
- Dosage and phone-number guards understand Hindi, Marathi and Bengali; medical cards are never sent to Google Search.
- Identical concurrent requests share one Gemini call; attachments are validated before images are decoded.
- Accessibility: inert page behind the mobile drawer, Ctrl/⌘ + K search shortcut, browser 404 page.

## 2026-11-29 — Structure

- Browser code type-checked and split into `app/`, `render/` and `landing/` modules; server split into `verify`, `guards` and `escalation`.
- Emergency directory and upload limits served from one source via `GET /api/config`.
- Prettier, `.editorconfig`, coverage gates raised to 99 %.

## 2026-11-28 — Interface and deployment

- Landing page with WebGL sky and Untitled-UI-style workspace with sub pages (`/app/cards`, `/app/samples`, `/app/emergency`, `/app/verification`).
- Cloudflare Workers deployment with edge rate limiting; Gemini model failover with per-model deadlines.

## 2026-11-27 — First release

- Multimodal Intake (text, voice, photos, PDFs) → Gemini structured output → Verification Engine → Action Card.
