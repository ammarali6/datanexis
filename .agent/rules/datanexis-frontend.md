# DATANEXIS Frontend Rules

Apply these rules to all work on the DATANEXIS frontend.

## Scope and repository safety

- Frontend implementation belongs in `frontend/`. The owner's approved `feature/supabase-auth` task also permits the supporting Supabase auth verifier and RLS migration; other backend changes remain out of frontend scope.
- Put newly discovered API requirements in `docs/frontend/BACKEND_REQUESTS.md` with route proposal, rationale, types and acceptance tests.
- Preserve user changes and unrelated report artifacts. Inspect `git status` before work; never reset, discard, or stage unrelated files.
- Keep credentials, tokens, `.env`, account databases, real datasets and model artifacts out of source, fixtures, logs and commits.
- Use Supabase Auth for public signup, sign-in, email confirmation and password recovery. Use direct Supabase Postgres storage with per-user RLS for the supported saved-data tables. The former FastAPI `/auth/*` and `/account/*` routes are retired; do not re-enable the legacy local-account service.
- Only the project URL and public publishable/legacy anon key may be supplied to the browser. Keep service-role keys, database passwords, SMTP credentials and signing secrets private. FastAPI verifies asymmetric Supabase access tokens for protected research routes.

## Architecture and data correctness

- Keep strict TypeScript. Reuse typed API clients and shared error handling; do not use `any` to bridge missing contracts.
- Historical candles, indicators, zones, analogs, evidence, explanations and model outputs come from the backend. Do not implement indicator formulas or evidence calculations in the browser.
- Consume the indicator registry/series contract in `docs/frontend/API_CONTRACT.md`. If it is not implemented, use explicitly labelled mock fixtures and write the requirement to `BACKEND_REQUESTS.md`.
- Respect UTC timestamps, as-of semantics, closed-candle boundaries and dataset/version metadata.
- Live Binance Spot WebSocket bars are optional display-only overlays. They never update backend history/evidence, and replay disables live updates.
- Show missing data, loading, stale, offline, unauthorized and backend-error states distinctly. Never silently fake success or switch from a failed live request to mock data.
- Model outputs are research evidence, not financial or trading advice. The locked test set must never be used by the UI.

## Extensibility

- A new widget, indicator adapter or theme must be addable in one module file using the typed discovery pattern in `FRONTEND_SPEC.md`.
- Avoid central switch statements, parallel registries, hard-coded duplicate schemas and feature-specific conditionals spread across components.
- Indicator modules describe rendering/metadata only; parameter validation and calculations are backend-owned.
- Preserve stable IDs for saved widget layouts, drawing collections, indicator sets and themes.

## UI and interaction

- Keep the DATANEXIS chart and branding original. The approved separate Full TradingView chart tab may embed only TradingView's free Advanced Chart widget; keep its own branding and attribution visible and keep it independent from Datanexis evidence.
- Send only the selected symbol, mapped interval and light/dark theme to the TradingView widget. Never send Datanexis candles, indicators, drawings, evidence, models, account data or other user data; never read widget output or state into Datanexis.
- Keep the exact boundary label `TradingView chart for free exploration. Not part of the Datanexis evidence.` and show an unavailable state if the script fails or times out. Review current widget terms before final release.
- Keep DATANEXIS candles interactive and readable: open on a recent viewport without discarding backend history, support direct plot pan, cursor-anchored wheel/pinch zoom, price-axis scaling, fit recent/all/reset, and fullscreen expand/collapse. Preserve exact backend OHLCV and as-of metadata; drawing modes must not silently block chart navigation.
- Support keyboard navigation, visible focus, accessible labels, non-color state cues, readable contrast and reduced motion.
- Drawing tools are annotations, never order controls. Long/Short drawing geometry is approved for entry/stop/target anchors, distances and reward-to-risk ratio only; do not calculate quantity or provide trading advice. Validate import files and bound undo history.
- Respect user-specific settings and data isolation. Never share one user's cached account state with another.
- Keep the global disclaimer and per-reading provenance visible.

## Validation and delivery

- Use documented project scripts; run typecheck, lint if configured, build, and the relevant browser-agent checklist after each phase.
- Verify loading, empty, error, replay, account and mock states; use the browser agent, not screenshots alone.
- Do not claim a browser check passed if the browser agent was unavailable or a live API/backend capability was missing.
- Commit one coherent, verified phase at a time on the approved `release/v0.50` branch. Do not amend or force-push. Preserve uncommitted changes and stop for guidance if the branch is dirty or ambiguous.
