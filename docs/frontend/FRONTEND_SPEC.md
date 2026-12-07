# DATANEXIS Frontend Specification

**Status:** v0.50 Antigravity handoff. A substantial frontend baseline already exists; inspect and extend the current source rather than rebuilding the scaffold.
**Frontend scope:** Google Antigravity owns UI implementation in `frontend/`; Codex maintains this specification and API handoff.
**Backend constraint:** Do not change backend code during Antigravity UI work. Record any new API requirement in `docs/frontend/BACKEND_REQUESTS.md`.

## Product goal

Build a polished, original, chart-focused frontend for DATANEXIS. Historical candles and analytical evidence come from the DATANEXIS backend; optional Binance live candles are display-only. The price-chart widget has two tabs: the DATANEXIS chart and a separate free TradingView Advanced Chart for exploration, with TradingView's branding and attribution visible.

The interface is an educational research tool, not a trading terminal. Do not add order entry, trade execution, buy/sell commands, position sizing, or language that presents a model output as advice. The audit records Long/Short position drawings as missing; treat them as an explicit scope question and do not add them without owner approval. If approved later, they may calculate drawing geometry only.

## Decisions and defaults

- **Stack:** React, Vite, TypeScript, retaining the existing repository's `frontend/` location.
- **Visual direction:** dark-first professional chart UI with original DATANEXIS identity, clear hierarchy, restrained accents and accessible contrast. Include light and high-contrast alternatives.
- **Initial indicators:** EMA 20/50, RSI 14, MACD, Bollinger Bands, ATR and Volume. These are selection defaults, not frontend-calculated formulas.
- **Authentication:** reuse the existing local FastAPI account API and SQLite-backed sessions. Accounts are created by the first admin or by an admin; there is no public registration.
- **Initial language:** English. Keep user-facing text organized for later localization; do not ship unreviewed translations.
- **Demo data:** use the available dataset version `2026-11-28` and a representative as-of point such as `2026-11-28T21:00:00Z`. This is a mock/demo timestamp, not a promised event date.

## Information architecture

### 1. Dashboard

Purpose: primary charting and evidence workspace.

The price chart keeps **Datanexis chart** as its default tab and places **Full TradingView chart** next to it.

```text
┌ DATANEXIS ─ Market ▾ ─ Timeframe ▾ ─ Replay time ─ Live status ─ Account ┐
├ Drawing tools ─ Indicators ─ Undo ─ Redo ─ Save layout ─ Theme ─ Explain ┤
│                                                                         │
│  Chart tabs (resizable): Datanexis | Full TradingView                         Evidence sidebar      │
│  candles, indicator overlays, drawings            structure / zones     │
│  and timeline                                      analogs / quality     │
│                                                                         │
├ watchlist / saved layouts / widget visibility ─────────────── disclaimer┤
```

- Symbol and timeframe controls use values returned by `GET /symbols`, but must not imply local data exists merely because a timeframe is configured.
- The primary chart uses historical closed candles from `GET /candles`; optional Binance live updates are visually distinguished and never mutate historical evidence.
- The evidence sidebar includes market structure, zones, analog/fractal summaries, daily statistics, key levels, bias research status, data quality, source, UTC as-of, dataset version and disclaimer.
- Explain invokes backend-provided text only.
- Evidence widgets can be added, removed, resized, reordered and hidden. Preserve a clear route back to a useful default layout.

### 1a. Full TradingView chart tab

- Embed only TradingView's free Advanced Chart widget from `https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js`. Use `BINANCE:BTCUSDT` and `BINANCE:ETHUSDT` for the selected BTC/USDT and ETH/USDT symbols.
- Map our timeframes `5m`, `15m`, `1h`, `4h`, `1d` to TradingView intervals `5`, `15`, `60`, `240`, `D`. Pass only the selected symbol, mapped interval and light/dark theme.
- Keep TradingView's side drawing toolbar, brand and attribution visible. Display this exact label: `TradingView chart for free exploration. Not part of the Datanexis evidence.`
- The widget is an independent display surface. Send no Datanexis candles, indicators, drawings, evidence, model output, account data or other user data to it. Read nothing from its chart, drawings, selections, storage or messages into DATANEXIS state or evidence.
- If the external script fails or times out offline, show a clear unavailable message while leaving the DATANEXIS chart and evidence usable. Do not substitute mock TradingView output.
- `THIRD_PARTY_NOTICES.md` records the widget. Review TradingView's current widget terms before final release; the release remains gated on that review.

### 2. Indicators dialog

```text
┌ Indicators ─ Search ─ Categories ───────────────────────────┐
│ Available: EMA, RSI, MACD, Bollinger, ATR, Volume           │
│ Added: name · parameter summary · overlay / pane · visibility│
│ [Add] [Configure] [Hide/Show] [Remove] [Apply] [Cancel]     │
└──────────────────────────────────────────────────────────────┘
```

- Registry metadata and computed series come from backend endpoints specified in `API_CONTRACT.md`.
- Dialog supports search, add, configure, hide/show, remove, overlay/sub-pane selection, parameter validation, and preview before applying.
- Indicator calculations must not run in the browser. The browser may format, scale and render backend series.
- For signed-in users, persist the selected indicator-set JSON per symbol/timeframe at `/account/data/indicator_sets/{item_id}`. The current generic endpoint enforces owner scope and payload limits but does not validate indicator IDs/parameters against a registry; do not present a save as registry-validated until the registry API exists. Signed-out defaults remain local and visibly unsaved.

### 3. Model Lab

- Compare validation-only metrics and confidence intervals.
- Show the current model prediction, model family/version, dataset version, as-of time, horizon, calibration note and feature-driver evidence.
- Make it explicit that probabilities are uncalibrated research estimates unless the API says otherwise, and are not trading advice.
- Never display locked test-set results as validation or trigger training from the UI.
- Predictions currently require the primary `1h` timeframe. Explain that limit in the UI.
- The daily-bias API currently provides validation baselines and a null probability because no model met retention. Render the prediction as unavailable, never as zero.

### 4. Account and settings

- Sign in, first-admin bootstrap when applicable, account identity and sign out.
- Admins can create user accounts using the existing admin API.
- Settings include themes, chart preferences, indicator sets and layouts, saved per user.
- Clearly show when a preference is only local/unsaved or when an API save fails. Never store credentials or tokens in mock fixtures.

### 5. Replay

- Select a local-time input but send an ISO-8601 UTC instant to the API.
- Historical endpoints accept `end` for candle/feature ranges and `t` for point-in-time evidence, zones, analogs, explanation and prediction.
- Replay uses closed candles only and disables live candle updates. Show replay time, data source and dataset version.

### 6. Research panels and evidence states

Use these implemented backend routes and render their status and provenance instead of computing analytical values in the browser:

| Panel | Backend source | Required presentation |
| --- | --- | --- |
| Daily statistics | `GET /statistics/daily` | Show sample `N`, Wilson interval when available, insufficient-evidence state below the API threshold, selected date range, UTC, dataset version and multiple-comparison warning. |
| Daily bias | `GET /bias/daily` | Show the validation baseline results and intervals. Current `prediction_probability_bullish` is null because no model met retention; render unavailable, never as zero or a current directional prediction. |
| Bias Check | `GET /bias/check` | Render the user-entered idea's observed outcome, ambiguity/gap/unresolved state, ATR settings, excursions and same-session historical comparison with `N` and intervals. Do not turn it into a command or personalized recommendation. |
| Key levels | `GET /levels/key` | Show P1/P2 status, confirmed reference levels, Fibonacci labels/source anchors and unavailable/partial states. |
| Volume profile | `GET /levels/profile` | Show source coverage and OHLCV volume-allocation approximation; do not imply trade-level volume. |
| Fractal paths | `GET /fractals` | Label paths as historical analog estimates, not forecasts; show match/group counts and insufficient-evidence state. |
| Explain | `GET /explain` | Render backend sections/glossary only. For 1h, validated daily statistics, levels and bias research status may also appear; preserve fallback and disclaimer. |

Every API-backed panel should show the selected symbol, UTC `as_of`, dataset version where present, explicit loading/empty/error states, and the educational disclaimer. Synthetic fixtures are allowed only in explicit mock mode with a persistent badge.

## Design system

### Canvas and candle presets

Provide three or four options in each group, independently selectable and previewable:

- **Canvas:** Midnight, Slate, Paper, High Contrast.
- **Candles:** Classic green/red, Color-safe blue/orange, Monochrome hollow/solid, Teal/rose.

Keep up/down meaning distinguishable without color alone (body fill, border, wick and/or iconography). Check text, controls, focus rings, chart labels and drawing handles in every canvas/candle pairing.

### Layout and interaction

- Responsive desktop-first chart workspace; on narrow screens stack chart, sidebar and panels without losing controls.
- Chart and evidence panels have visible titles, predictable empty/loading/error states and keyboard-accessible controls.
- Toolbars must not obscure the price scale, timeline or drawing handles.
- Use a consistent spacing, typography, radius, elevation and focus system; avoid overly saturated neon and dense decoration.
- Use UTC labels for API as-of values and label local-time inputs clearly.
- Maintain readable tables and chart labels at 200% zoom.

### Extensibility: one file per addition

Use typed, discoverable modules rather than a central switch statement:

- `src/widgets/<widget-id>.tsx`: a widget descriptor plus its component.
- `src/indicators/<indicator-id>.ts`: client metadata/render mapping only; calculation parameters/series are obtained from the backend registry/API. Do not implement formulas here.
- `src/themes/<theme-id>.ts`: a complete theme descriptor and CSS variable values.

Use the project-appropriate Vite discovery/registry mechanism so adding one module makes it available without editing multiple registries. A new widget must declare its stable ID, display name, defaults, required data and renderer. A new theme must satisfy a typed token contract. A new indicator module must reference an API registry ID and typed output style. Do not hide unsupported backend indicators behind fake calculated values.

## Interaction requirements

### Chart and live candles

- Support BTC/USDT and ETH/USDT and configured `5m`, `15m`, `1h`, `4h`, `1d` intervals when data is available.
- Use an original chart presentation, with pan/zoom, crosshair, visible price/time axes, OHLCV tooltip and resize support.
- Live Spot WebSocket URL pattern: `wss://stream.binance.com:9443/ws/{lowercase-symbol}@kline_{interval}`. Keep the stream optional, visibly marked, reconnect with bounded backoff, and stop it during replay.
- The last forming Binance candle is not a closed backend candle. It must not change the stored history, indicator evidence, model prediction, zones or analogs. Explain this distinction in the UI.
- Never imply 5m historical coverage exists when backend history returns 404.

### Drawings

Provide trend line, ray, horizontal line, vertical line, parallel channel, Fibonacci retracement, rectangle, text note and measure/ruler. Each drawing supports selection, move/resize where meaningful, edit properties, hide/show, lock/unlock, delete and safe undo/redo.

- Persist drawings per signed-in user, symbol and timeframe using the account-data API until/unless a typed drawing endpoint is approved.
- Maintain a bounded undo/redo history and avoid persisting every pointer-move event.
- Imported drawing data is validated; invalid or oversized input produces a visible error.
- Drawings are annotations, never trading orders or advice.

### Errors and accessibility

- Distinguish no data, missing local dataset (404), expired session, backend error and network error.
- Do not silently substitute mock data in the live/demo environment.
- Provide keyboard focus, accessible names, non-color status cues, reduced-motion support and form labels.
- Keep secrets out of logs, browser storage other than the existing supported session strategy, source, fixtures and screenshots.

## Acceptance criteria

1. `npm ci`, typecheck, lint (if configured) and production build pass from `frontend/`.
2. Browser agent verifies each phase and its critical interactions before phase commit.
3. Dashboard history loads from the backend; unavailable local 5m data is an explicit state, not fabricated candles.
4. Live candle status/reconnect/offline behavior is visible; replay pauses live updates; live data does not alter evidence.
5. Backend indicator registry drives the dialog and all rendered indicator values. No frontend indicator formula is used as authoritative data.
6. All listed drawings can be created, selected, edited, hidden/locked/deleted, undone/redone, and saved/restored per user and symbol/timeframe.
7. Four-or-fewer canvas and candle presets are previewable and readable with keyboard focus.
8. Auth uses existing API semantics; user data is owner-scoped; account state is not faked by mock mode.
9. Evidence panels show source, UTC as-of, dataset version and disclaimer. Explain text is returned by backend only.
10. Model Lab shows validation-only metrics and current supported predictions without using the locked test set.
11. Adding one widget, indicator adapter or theme module requires adding one file, not modifying a central switch or several registries.
12. Mock mode is explicit, deterministic, visibly labelled and never an implicit production fallback.
13. The chart has adjacent **Datanexis chart** and **Full TradingView chart** tabs, with Datanexis selected by default. TradingView receives only symbol, interval and light/dark theme; branding, attribution, side drawing toolbar and the exact boundary label remain visible; offline script failure shows a fallback.
14. Research panels use only the documented backend results, show sample N/intervals and insufficient-evidence states, and never transform unavailable bias output or historical paths into a recommendation or forecast.
15. Before final release, record a review of TradingView's current widget terms. This review is a release gate.
16. Long/Short position drawings remain excluded until the owner approves that scope; any future implementation is drawing geometry only and cannot output orders, position sizing or advice.
