# Prompt for Google Antigravity

```text
You are implementing the DATANEXIS frontend redesign. Start in PLAN MODE.

## First actions

1. Inspect the repository state, current branch, `frontend/`, `docs/frontend/FRONTEND_SPEC.md`, `docs/frontend/API_CONTRACT.md`, `docs/frontend/BACKEND_TASKS.md`, `.agent/rules/datanexis-frontend.md`, and `.agent/workflows/verify-ui.md`.
2. Do not edit files in plan mode. Return a short implementation plan with architecture, risks, dependencies, phase acceptance checks, and backend blockers.
3. Wait for plan approval before implementation. Preserve all user changes and unrelated report files.
4. After approval, work on branch `feature/frontend`. Inspect whether it exists and review `git status` first. The preparation docs and unrelated report files may be uncommitted: preserve them, never use `git add -A`, and do not stage unrelated files. Create/switch branches only if Git can do so without overwriting or losing any changes. If an existing branch conflicts with untracked files, stop and report the exact paths before proceeding. Do not reset, discard, amend or force-push.

## Product and scope

Build an original DATANEXIS professional charting frontend in the existing `frontend/` folder using React, Vite and TypeScript unless the approved plan identifies a concrete incompatibility. Use the approved dark-first chart-focused visual direction, original DATANEXIS identity, accessible canvas/candle presets, and English UI. Do not embed TradingView, use TradingView branding, or build trading/order-entry tools.

Deliver:
- Historical Binance Spot candles from the existing FastAPI API and optional public Binance live kline candles for 5m, 15m, 1h, 4h and 1d.
- Full drawing tools: trend line, ray, horizontal/vertical lines, channels, Fibonacci retracement, rectangle, text and measure; editing, hide/show, lock, undo/redo and per-user save.
- Backend-computed indicators managed by a registry/dialog: add, configure, hide, remove, overlay or sub-pane. Initial list: EMA 20/50, RSI 14, MACD, Bollinger Bands, ATR and Volume.
- 3–4 canvas presets and 3–4 candle presets.
- Login and per-user preferences, drawings, indicator sets and layouts.
- Evidence dashboard, zones, analogs, replay, backend-only Explain, Model Lab and visible educational disclaimer.
- Extensible one-file additions for widget, indicator adapter and theme.

## Non-negotiable backend boundary

Do not change backend Python, migrations, configuration or existing API behavior. The backend already provides health, symbols, candles, fixed feature rows, zones, analogs, evidence, deterministic `/explain`, model prediction/validation, authentication, account export/deletion and generic owner-scoped JSON storage. Read the API contract for exact paths, payloads, limits and auth requirements.

Indicator registry, configurable indicator-series API, and selected-indicator explanation API are not implemented. The authenticated `indicator_sets` account-data category now uses the existing generic owner-scoped CRUD and export routes; its generic JSON payload is not validated against indicator definitions. When the UI needs unimplemented APIs, create/update `docs/frontend/BACKEND_REQUESTS.md` with the requirement, proposed contract, rationale and acceptance tests. Continue using explicit mocks for unimplemented paths until a separately approved backend implementation exists. Do not pretend a mock result came from the live backend.

Use `/candles` for stored closed-candle history and `/features` only for currently available precomputed features. Existing `GET /features` is not the new configurable indicator registry. Existing generic account categories include preferences, drawings, layouts, watchlists, notes, reading history and indicator_sets.

The configured 5m timeframe may have no local history. Treat API 404 as a real missing-data state; never fill it with fabricated values. Binance live candles are optional, display-only and never change evidence, model, zones, analogs or stored bars. Replay disables live updates. Do not train models or use the locked test set.

## Architecture requirements

- Strict typed API client; centralize auth refresh and explicit errors.
- Keep server-derived data and front-end presentation separate.
- Provide deterministic fixture-backed UI via explicit development-only mock mode with a persistent MOCK DATA badge. Never auto-fallback from API failures; disable mocks in production.
- Keep time in UTC at API boundaries; label local replay input clearly.
- Store settings with existing owner-scoped APIs where possible; record any missing API capability in `BACKEND_REQUESTS.md`.
- Implement one-file discovery for widgets, indicator display adapters and themes. Do not scatter central registry edits or formulas across components.
- Keep secrets/tokens out of fixtures, logs, source and commits.

## Required implementation phases

Work in this order; finish and verify each phase before committing it:

1. **Scaffold and mocks** — app shell, typed API client, routes, fixture scenarios, explicit mock banner, loading/empty/error states.
2. **Chart and live data** — evaluate chart library/license in plan; implement original chart layout, backend history, timeframe controls, Binance display-only live feed and reconnect states.
3. **Indicators** — registry-driven dialog and backend series integration; use fixtures and add backend requests where endpoints are absent.
4. **Drawings** — every required drawing type, editing, styles, selection, undo/redo, validation and account persistence.
5. **Themes** — 3–4 canvas and candle presets, preview/reset, accessibility checks and one-file theme extension.
6. **Auth** — existing local API bootstrap/login/refresh/logout/admin user creation and isolated account settings.
7. **Evidence panels and replay** — zones, analogs, market structure/data quality, UTC replay and live pause.
8. **Explain and Model Lab** — backend-generated Explain only; validation-only metrics, prediction/evidence/feature drivers and honest unavailable states.
9. **Customizable layout** — one-file widget modules, visibility/add/remove/order/resize and per-user layout save/restore.
10. **Polish and tests** — responsive/accessibility pass, empty/error states, browser/network checks, docs/backend requests finalization.

## Verification and commits

- Use the browser agent after every phase using `.agent/workflows/verify-ui.md`. Record which checks used mocks versus live API. If browser agent is unavailable, report the limitation; do not claim browser verification.
- Run `npm ci`, typecheck, lint if configured, and production build as applicable; run focused tests and full available suite before final phase.
- Before each phase commit, inspect `git diff`, `git status`, and ensure no `.env`, database, model/data artifacts, report files or secrets are staged.
- Make one coherent commit per completed phase on `feature/frontend`, using the repository's imperative commit style. Never amend commits or force push.
- Do not claim end-to-end live indicator success until the corresponding backend API exists. Keep outstanding backend tasks in `docs/frontend/BACKEND_REQUESTS.md`.
- At completion, report commits, tests, browser checks, backend blockers, known limitations and the exact local run command.

Now remain in PLAN MODE and present your plan. Do not start implementation until it is approved.
```
