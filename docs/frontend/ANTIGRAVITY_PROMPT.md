# Prompt for Google Antigravity

```text
You are implementing the DATANEXIS frontend redesign. Start in PLAN MODE.

## First actions

1. Inspect the repository state, current branch, `frontend/`, `docs/frontend/FRONTEND_SPEC.md`, `docs/frontend/API_CONTRACT.md`, `docs/frontend/BACKEND_TASKS.md`, `.agent/rules/datanexis-frontend.md`, and `.agent/workflows/verify-ui.md`.
2. Do not edit files in plan mode. Return a short implementation plan with architecture, risks, dependencies, phase acceptance checks, and backend blockers.
3. Wait for plan approval before implementation. Preserve all user changes and unrelated report files.
4. After approval, use the active `release/v0.50` branch if it is available and safe. Inspect `git status`; preserve all user changes, never use `git add -A`, and do not stage unrelated files. Do not reset, discard, amend, force-push, or switch branches if that risks untracked or modified files.

## Product and scope

Continue the existing DATANEXIS frontend in `frontend/` using React, Vite and TypeScript. Inspect the current implementation before editing; do not replace the working scaffold or duplicate existing features. Keep the original DATANEXIS identity, dark-first chart workspace, accessible canvas/candle presets, and English UI. Do not build order entry, trade execution, buy/sell commands, or position sizing.

Deliver:
- Historical Binance Spot candles from the existing FastAPI API and optional public Binance live kline candles for 5m, 15m, 1h, 4h and 1d.
- Two adjacent chart tabs: the existing **Datanexis chart** and **Full TradingView chart**. Keep Datanexis selected by default. The TradingView tab uses the free Advanced Chart widget script `https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js`, with `BINANCE:BTCUSDT` / `BINANCE:ETHUSDT`, our `5m/15m/1h/4h/1d` mapped to `5/15/60/240/D`, and only the selected symbol, interval and light/dark theme passed to the widget. Keep TradingView branding, attribution and the side drawing toolbar visible, and show the exact label `TradingView chart for free exploration. Not part of the Datanexis evidence.` If the script cannot load, show an offline/unavailable fallback. Send no Datanexis data into the widget and read nothing from it into DATANEXIS.
- Full drawing tools: trend line, ray, horizontal/vertical lines, channels, Fibonacci retracement, rectangle, text and measure; editing, hide/show, lock, undo/redo and per-user save.
- Long/Short position drawings are recorded as missing in the audit and remain out of scope until the owner approves them. Do not add order behavior, sizing or advice; any later approval permits geometry-only annotations.
- Backend-computed indicators managed by a registry/dialog: add, configure, hide, remove, overlay or sub-pane. Initial list: EMA 20/50, RSI 14, MACD, Bollinger Bands, ATR and Volume.
- 3–4 canvas presets and 3–4 candle presets.
- Login and per-user preferences, drawings, indicator sets and layouts.
- Evidence dashboard, zones, analogs, replay, backend-only Explain, Model Lab and visible educational disclaimer.
- Research panels backed by `/statistics/daily`, `/bias/daily`, `/bias/check`, `/levels/key`, `/levels/profile` and `/fractals`, including N/intervals, as-of/version, partial/missing-data states and historical-only labels.
- Extensible one-file additions for widget, indicator adapter and theme.

## Non-negotiable backend boundary

Do not change backend Python, migrations, configuration or existing API behavior. The backend already provides health, symbols, candles, fixed feature rows, zones, analogs, evidence, deterministic `/explain`, model prediction/validation, authentication, account export/deletion and generic owner-scoped JSON storage. Read the API contract for exact paths, payloads, limits and auth requirements.

Indicator registry, configurable indicator-series API, and selected-indicator explanation API are not implemented. The authenticated `indicator_sets` account-data category now uses the existing generic owner-scoped CRUD and export routes; its generic JSON payload is not validated against indicator definitions. When the UI needs unimplemented APIs, create/update `docs/frontend/BACKEND_REQUESTS.md` with the requirement, proposed contract, rationale and acceptance tests. Continue using explicit mocks for unimplemented paths until a separately approved backend implementation exists. Do not pretend a mock result came from the live backend.

Use `/candles` for stored closed-candle history and `/features` only for currently available precomputed features. Existing `GET /features` is not the new configurable indicator registry. Existing generic account categories include preferences, drawings, layouts, watchlists, notes, reading history and indicator_sets.

The configured 5m timeframe may have no local history. Treat API 404 as a real missing-data state; never fill it with fabricated values. Binance live candles are optional, display-only and never change evidence, model, zones, analogs or stored bars. Replay disables live updates. The TradingView widget is an isolated exploration surface: pass only symbol, interval and display theme; do not pass Datanexis payloads or consume widget output. Review TradingView's current widget terms before final release; `THIRD_PARTY_NOTICES.md` already records the embed. Do not train models or use the locked test set.

## Architecture requirements

- Strict typed API client; centralize auth refresh and explicit errors.
- Keep server-derived data and front-end presentation separate.
- Provide deterministic fixture-backed UI via explicit development-only mock mode with a persistent MOCK DATA badge. Never auto-fallback from API failures; disable mocks in production.
- Keep time in UTC at API boundaries; label local replay input clearly.
- Store settings with existing owner-scoped APIs where possible; record any missing API capability in `BACKEND_REQUESTS.md`.
- Implement one-file discovery for widgets, indicator display adapters and themes. Do not scatter central registry edits or formulas across components.
- Keep secrets/tokens out of fixtures, logs, source and commits.

## Required implementation phases

Inspect the existing source and work only on remaining approved gaps. Do not rebuild completed features. Finish and verify each approved phase before committing it:

1. **Scaffold and mocks** — app shell, typed API client, routes, fixture scenarios, explicit mock banner, loading/empty/error states.
2. Chart, live data and source tabs - preserve the current Datanexis chart; add/verify the adjacent Full TradingView chart tab and its strict display-only boundary.
3. **Indicators** — registry-driven dialog and backend series integration; use fixtures and add backend requests where endpoints are absent.
4. **Drawings** — every required drawing type, editing, styles, selection, undo/redo, validation and account persistence.
5. **Themes** — 3–4 canvas and candle presets, preview/reset, accessibility checks and one-file theme extension.
6. **Auth** — existing local API bootstrap/login/refresh/logout/admin user creation and isolated account settings.
7. Evidence panels and replay - daily statistics, daily-bias baseline status, Bias Check, key levels/Fibonacci, volume profile, fractal paths, zones, analogs, market structure/data quality, UTC replay and live pause.
8. **Explain and Model Lab** — backend-generated Explain only; validation-only metrics, prediction/evidence/feature drivers and honest unavailable states.
9. **Customizable layout** — one-file widget modules, visibility/add/remove/order/resize and per-user layout save/restore.
10. **Polish and tests** — responsive/accessibility pass, empty/error states, browser/network checks, docs/backend requests finalization.

## Verification and commits

- Use the browser agent after every phase using `.agent/workflows/verify-ui.md`. Record which checks used mocks versus live API. If browser agent is unavailable, report the limitation; do not claim browser verification.
- Run `npm ci`, typecheck, lint if configured, and production build as applicable; run focused tests and the available backend suite using the documented command that excludes the spent locked final-evaluation file.
- Before each phase commit, inspect `git diff`, `git status`, and ensure no `.env`, database, model/data artifacts, report files or secrets are staged.
- Make one coherent commit per completed approved phase on `release/v0.50`, using the repository imperative commit style. Never amend commits or force-push.
- Do not claim end-to-end live indicator success until the corresponding backend API exists. Keep outstanding backend tasks in `docs/frontend/BACKEND_REQUESTS.md`.
- Verify the TradingView symbol/timeframe/theme mapping, attribution, side toolbar, exact boundary label and offline fallback. Before final release, review the current TradingView widget terms; keep that review as an explicit release gate.
- At completion, report commits, tests, browser checks, backend blockers, known limitations and the exact local run command.

Return the implementation plan in PLAN MODE and wait for the user's approval before editing.
```
