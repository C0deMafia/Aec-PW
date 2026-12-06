# Contributing to LifeBridge

## Setup

```bash
npm ci                     # installs dependencies and the git hooks (husky)
cp .env.example .env       # set GEMINI_API_KEY (https://aistudio.google.com/apikey)
npm run dev                # http://localhost:8080
```

Node.js ≥ 22 is required.

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Server with reload (`tsx watch src/server.ts`) |
| `npm run check` | Format check → lint → both type checks → tests with coverage gates (what CI runs) |
| `npm run lint` / `npm run lint:fix` | ESLint (type-aware for TypeScript) / with auto-fix |
| `npm run format` | Prettier on the whole repo |
| `npm run typecheck` | `tsc` for server + tests, and `checkJs` for `public/js` |
| `npm test` | Vitest with coverage (lines/functions/statements ≥ 99 %, branches ≥ 98 %) |
| `npm run build` / `npm start` | Compile to `dist/` / run the compiled server |
| `npm run cf:deploy` | Deploy to Cloudflare Workers |

Git hooks: **pre-commit** runs Prettier and ESLint `--fix` on staged files; **pre-push** runs `npm run typecheck`.

## Architecture layers

| Layer | Folder | Rule |
|---|---|---|
| Domain | `src/domain/` | Pure functions and types: schema, verification, guards, escalation, contacts. No I/O. |
| Services | `src/services/` | I/O and orchestration: Gemini client, prompt building, cache, `analyzeIntake`. |
| HTTP | `src/routes/`, `src/middleware/`, `src/staticSite.ts`, `src/app.ts` | Express wiring only; `createApp(deps)` takes every dependency injected. |
| Runtimes | `src/server.ts`, `src/worker.ts`, `src/bootstrap.ts` | Cloud Run and Cloudflare entry points sharing one bootstrap. |
| Browser | `public/js/` | Vanilla ES modules with JSDoc types: `app/` controllers, `render/` pure DOM builders, `landing/` landing page. |

`docs/TRD.md` is the technical source of truth; `docs/PROCESS_FLOW.md` shows the request pipeline.

## Coding conventions

- TypeScript `strict`; browser code is type-checked through JSDoc (`tsconfig.frontend.json`).
- Small functions (≤ 50 lines, complexity ≤ 8, ≤ 20 statements), early returns, no nested ternaries, braces on every block.
- No magic numbers in application code: use named constants.
- Every exported symbol has a one-line TSDoc/JSDoc comment; every module starts with a short description of its responsibility.
- Errors: server code throws `AppError` and logs through `src/logger.ts` (never Intake content); browser fallbacks are named and commented, and user-visible failures go through the status region.
- Security: model output is rendered with `textContent` only; phone numbers come only from `src/domain/contacts.ts`; never weaken the CSP in `src/middleware/security.ts` / `public/_headers` (a test keeps them in sync).
- Every behaviour change needs a test; never lower coverage gates or disable lint rules to make a check pass.

## Commits and branches

- One logical change per commit; run `npm run check` before pushing.
- The repository keeps a single `main` branch.
