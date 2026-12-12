# Prompt for Google Antigravity

Paste the block below into the existing DATANEXIS Antigravity project. The final product name is pending; keep `DATANEXIS` as a replaceable placeholder.

```text
You are continuing the existing DATANEXIS frontend in this repository. Implement a public-facing user experience redesign based on the current source and the owner's visual direction: accessible black-and-white neumorphism, inspired by a softly elevated dashboard reference. Do not copy the reference product's brand, text, or exact layout. The owner will provide the final product name later.

## Start safely

1. Inspect `git status`, current branch, `frontend/`, `docs/frontend/FRONTEND_SPEC.md`, `docs/frontend/API_CONTRACT.md`, `docs/frontend/BACKEND_REQUESTS.md`, `.agent/rules/datanexis-frontend.md`, and `.agent/workflows/verify-ui.md`.
2. Preserve all existing edits, untracked files, reports, and user work. Do not reset, discard, stage, commit, push, amend or switch branches. Never use `git add -A`.
3. Read the latest public-access, auth, and design requirements in `FRONTEND_SPEC.md`; they supersede older dark-first/admin-created-account assumptions in the existing source and handoff.
4. Work in `frontend/` only. Do not edit backend code, migrations, production environment files, credentials, datasets, model artifacts or locked evaluation data. Record any new backend needs in `BACKEND_REQUESTS.md`.

## Product experience

- Build a welcoming access page shown before the protected dashboard. It should provide clear Sign up and Sign in paths, email verification and password recovery states, and a short plain-language description of DATANEXIS as an educational historical research dashboard.
- After verified sign-in, take the user into a clean, useful dashboard with clear labels, sensible defaults and a simple navigation hierarchy. Keep admin, account management, API diagnostics, mock-data controls and developer tools out of normal user navigation; any admin area must be role-protected.
- The user wants a monochrome black-and-white interface. Make light silver/porcelain the default and provide a charcoal/graphite theme. Use gentle raised/inset surfaces for cards, fields and controls, with restrained depth. Maintain WCAG-conscious text/control contrast, visible keyboard focus, clear borders where needed, reduced motion, and status cues that do not depend on color or shadow alone. Keep the DATANEXIS chart readable and preserve all existing chart/evidence functionality.
- Use `DATANEXIS` as a temporary, easy-to-replace product name. Do not invent brand copy or capabilities.

## Hosted public account boundary

- Supabase Auth/Postgres integration is present in the current source. Before changing it, inspect `frontend/src/auth/`, `frontend/src/lib/supabaseUserData.ts`, `backend/app/services/supabase_auth.py`, the SQL migration, and `docs/SUPABASE_SETUP.md`.
- Live project configuration and dashboard setup are separate from source code. If configuration is missing, preserve the not-configured state; never use mocks to claim a real sign-up or saved server record.
- The browser may receive only the Supabase URL and public publishable/legacy anon key. Never place service-role keys, database passwords, SMTP credentials or JWT signing secrets in client code, Vite variables, logs, screenshots, docs or commits.
- Supabase Auth stores identity. Saved preferences, drawings, layouts, indicator sets, watchlist entries and notes use direct Supabase tables protected by RLS. FastAPI independently verifies asymmetric Supabase JWTs for protected research endpoints. The retired FastAPI account routes are not active.
- Do not imply that email confirmation, recovery, saved-data persistence, export, account deletion or cross-user isolation has been verified until the live dashboard steps in `docs/SUPABASE_SETUP.md` are complete.

## Preserve data and evidence rules

- FastAPI remains authoritative for candles, indicators, levels, evidence, statistics, explanations and model outputs. Do not calculate or fabricate analysis in the browser, silently fall back to mock values, or claim missing APIs exist.
- Respect UTC/as-of metadata, closed candles, dataset versions, missing-data states, and the locked test cutoff. Never inspect the locked final test, start model training, or download data.
- Binance live bars remain display-only; replay pauses them. TradingView remains an isolated exploration widget: send only selected symbol, mapped timeframe and display theme; never send DATANEXIS data or read TradingView state/output. Keep TradingView branding, attribution, its side toolbar, the exact boundary label, and the offline fallback.
- Keep the educational disclaimer and historical-only language visible. Do not add orders, buy/sell commands, sizing, or personalized financial advice.

## Implementation and review

1. First give a short implementation plan tied to the actual current code. Then implement the redesign in the existing patterns without replacing already-working features.
2. Make the layout responsive and accessible. Include sign-up/sign-in/recovery screens and their honest provider-configuration states, plus a user-first dashboard hierarchy and separated protected admin/developer affordances.
3. Add or update focused frontend tests for the new flows and key accessibility states. Run the existing frontend typecheck, tests, and production build using repository scripts; do not run model training or backend suites as part of this UI task.
4. Follow `.agent/workflows/verify-ui.md` for browser review if the Antigravity browser is available. If it is not, report that limitation and do not claim browser verification.
5. Update the frontend spec or API/backend handoff if actual implementation reveals a mismatch. Do not stage or commit any work.
6. Report changed files, checks, browser-review status, what works, what is blocked on hosted provider/backend setup, and the exact next configuration steps. Do not ask the owner for branding details now; they will send the final name later.
```
