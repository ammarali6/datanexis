# Verify DATANEXIS UI

Use this workflow after every implementation phase and before each phase commit.

## Preconditions

1. Confirm the current approved branch is `release/v0.50` and inspect `git status`.
2. Start the frontend and required local API services using the documented commands. Do not start training.
3. Select either live API mode or explicit mock mode. The UI must display a mock-data badge when fixtures are active.
4. Open the dashboard in the browser agent at the configured local Vite URL.
5. Record whether each result uses fixtures or live local API data.

## Browser checks

### Scaffold and mock data

- Dashboard renders with no console errors and no unhandled request failures.
- Mock mode is explicit, shows its badge, and presents success, loading, empty, unavailable-data and error scenarios.
- Production mode never silently falls back to fixtures.
- Verify keyboard focus and layout at desktop and narrow viewport widths.

### Chart and live data

- Select BTC/USDT and ETH/USDT; test 5m, 15m, 1h, 4h and 1d.
- For missing local 5m data, verify a clear no-history state, not fabricated live history.
- Check pan/zoom, crosshair, axes, OHLCV tooltip, resize and selected as-of metadata.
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
- Test all listed tools: trend line, ray, horizontal/vertical line, channel, Fibonacci, rectangle, text and measure.
- Save, reload and verify per-user + symbol + timeframe isolation.
- Import/export valid drawings; reject malformed and oversized files without crashing.

### Themes, auth and saved settings

- Preview each canvas and candle preset; verify readable contrast and focus state; reset to default.
- Sign in, refresh expired access token, sign out, and verify an unauthenticated state.
- Verify admin bootstrap is only shown when applicable; admins can create users through the existing API.
- Save/reload preferences, indicator sets, drawings and layouts; test two accounts for cross-user isolation.
- Verify API errors do not display tokens or secrets.

### Evidence, Explain and Model Lab

- Check zones, analogs, structure and data-quality panels against their API responses.
- Check daily statistics, key levels/Fibonacci, volume profile and Fractal Finder against their documented endpoints; show sample N, intervals, source/as-of/version metadata, coverage gaps and insufficient-evidence states as supplied.
- Daily bias must show validation baselines and render `prediction_probability_bullish: null` as unavailable, never zero. Bias Check must preserve ambiguous, gap, unresolved and in-progress states without turning them into advice.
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
