# Verify DATANEXIS UI

Use this workflow after every implementation phase and before each phase commit.

## Preconditions

1. Confirm the task branch is appropriate and inspect `git status`. The Supabase integration task uses `feature/supabase-auth`; the release target remains `release/v0.50`.
2. Start the frontend and required local API services using the documented commands. Do not start training.
3. Select either live API mode or explicit mock mode. The UI must display a mock-data badge when fixtures are active.
4. Open the dashboard in the browser agent at the configured local Vite URL.
5. Record whether each result uses fixtures or live local API data.

## Browser checks

Before opening or interacting with a dashboard preview, inspect its replay cutoff. Close or reload any preview whose effective candle, indicator, or evidence cutoff is later than `2025-06-30T23:00:00Z`; do not read or compare its values. Keep live updates off and verify every panel's as-of label is at or before the cutoff. If the preview's cutoff cannot be established safely, stop and report the blocker instead of inspecting it.

### Scaffold and mock data

- Dashboard renders with no console errors and no unhandled request failures.
- Mock mode is explicit, shows its badge, and presents success, loading, empty, unavailable-data and error scenarios.
- Production mode never silently falls back to fixtures.
- Verify keyboard focus and layout at desktop and narrow viewport widths.

### Chart and live data

- Select BTC/USDT and ETH/USDT; test 5m, 15m, 1h, 4h and 1d.
- Verify the UI reads `GET /symbols/availability` and presents installed timeframe choices and closed-history bounds. For missing local 5m data, verify a clear no-history state, not fabricated live history; do not treat availability metadata as a substitute for handling a subsequent candle 404.
- Check direct plot drag-pan, cursor-anchored wheel/trackpad zoom, price-axis drag scaling, zoom buttons, fit-recent, fit-all, reset-to-latest and fullscreen enter/exit.
- Confirm the initial viewport is readable (about 100 recent bars when available), while panning/replay and indicator points still retain the full backend candle history.
- Check crosshair, visible price/time axes, OHLCV tooltip, chart/widget resize, narrow viewport, and unchanged closed-bar/as-of metadata. Try pan/zoom with drawing mode off and verify drawing gestures work only when an active tool is selected.
- Connect/disconnect Binance live feed; inspect connecting/live/reconnecting/offline states and bounded reconnect.
- Verify forming candles are visibly display-only and do not alter API evidence or closed-bar history.
- Enter replay time and verify it requests historical API data and stops/greys live updates; return to latest.

### TradingView exploration tab

- Confirm the adjacent tabs read **Datanexis chart** and **Full TradingView chart**, with Datanexis selected by default.
- Check BTC/USDT and ETH/USDT map to `BINANCE:BTCUSDT` and `BINANCE:ETHUSDT` and that `5m/15m/1h/4h/1d` map to `5/15/60/240/D`.
- Verify the widget receives only symbol, interval and light/dark theme; it receives no Datanexis candles, indicators, evidence, drawings, account data or model output, and its output/state never enters DATANEXIS.
- Verify the side drawing toolbar, TradingView branding and attribution remain visible, along with the exact label `TradingView chart for free exploration. Not part of the Datanexis evidence.`
- Block the external script or use offline mode; confirm the TradingView tab shows an unavailable message while the Datanexis chart remains usable.

### Indicators

- Open dialog; search registry; add, configure, overlay/pane-place, hide/show, remove and reset indicators.
- Verify parameters are validated against the server registry; unsupported IDs show an explicit error.
- Compare plotted points to `/indicators/series` timestamps and values, including null warm-up points.
- Verify changing symbol/timeframe/replay requests matching series and never uses frontend-calculated substitutes.

### Drawings

- Create, select, edit, move/resize, hide/show, lock/unlock, delete and undo/redo every supported drawing type.
- Test trend line, ray, horizontal/vertical line, channel, Fibonacci, rectangle, text, measure and approved Long/Short geometry-only annotations. Verify that position drawings show only anchors, distances and a ratio; they must have no quantity, order or advice behavior.
- Save, reload and verify per-user + symbol + timeframe isolation.
- Import/export valid drawings; reject malformed and oversized files without crashing.

### Themes, auth and saved settings

- Preview each canvas and candle preset; verify readable contrast and focus state; reset to default.
- Verify a clear not-configured screen when Supabase URL/key are absent; never treat a mock session as a real account.
- Test signup, confirmation callback/resend cooldown, login, password recovery, access-token refresh, logout, and signed-out route guard against the configured project.
- Save/reload preferences, indicator sets, drawings, layouts, watchlist entries and notes. Test two accounts for cross-user isolation using the manual SQL check in `docs/SUPABASE_SETUP.md`.
- Confirm email delivery and cross-user RLS only after the actual Supabase project is configured; local mocked tests do not verify the hosted project.
- Verify API errors do not display tokens or secrets.

### Evidence, Explain and Model Lab

- Check zones, analogs, structure and data-quality panels against their API responses.
- Check daily statistics, key levels/Fibonacci, volume profile, profile reactions and Fractal Finder against their documented endpoints; show sample N, intervals, source/as-of/version metadata, coverage gaps and insufficient-evidence states as supplied. Profile reaction values come only from `GET /levels/profile/reactions`.
- Daily bias must show validation baselines and render `prediction_probability_bullish: null` as unavailable, never zero. Bias Check must preserve ambiguous, gap, unresolved and in-progress states without turning them into advice.
- With a signed-in account, explicitly save a Bias Check, reload it from `notes`, verify the original UTC `as_of` and dataset version remain visible, and delete it. Verify another user's notes are never shown and unsigned/mock sessions never claim server persistence.
- Fractal paths must retain the historical-analogs-not-forecasts label and never be presented as a predicted price path.
- Verify source, UTC as-of time, dataset version and educational disclaimer are visible.
- Explain invokes backend text only; verify its numeric statements match response data and fallback is visible.
- Model Lab: show validation-only metrics, intervals, model version, dataset version, prediction horizon and feature drivers.
- Verify model-prediction unsupported timeframe/missing-artifact states; never display locked test results as validation.

### Custom layout and final pass

- Add/remove widgets from the one-file registry, reorder/resize, save and restore layout.
- Confirm stable widget IDs survive reload and unknown IDs are safely ignored/reported.
- Check responsive layout, keyboard access, console/network errors, live/mock badge and disclaimer.
- Before release, review the current TradingView widget terms and record the review outcome; source-level UI checks alone do not satisfy this release gate.
- Capture concise browser-agent evidence for the phase and its failures.

## Phase gate

Do not commit a phase until its applicable checks pass and documented failures are resolved or recorded in `docs/frontend/BACKEND_REQUESTS.md`. If a required backend endpoint is unavailable, validate the UI against explicit fixtures, record that live integration remains blocked, and do not claim the API-backed acceptance check passed. The TradingView terms review remains a final-release gate.
