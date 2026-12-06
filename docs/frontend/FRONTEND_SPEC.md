# DATANEXIS Frontend Specification

**Status:** Approved defaults for Antigravity planning; implementation has not started
**Frontend scope:** `frontend/` only
**Backend constraint:** Do not change backend code. Record required API work in `docs/frontend/BACKEND_REQUESTS.md`.

## Product goal

Build a polished, original, chart-focused frontend for DATANEXIS. It should feel familiar to users of professional charting applications without copying TradingView branding or embedding TradingView. Historical candles and indicator calculations come from the DATANEXIS backend; optional live candles come from the public Binance Spot WebSocket and are display-only.

The interface is an educational research tool, not a trading terminal. Do not add order entry, trade execution, long/short position tools, or language that presents a model output as advice.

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

```text
┌ DATANEXIS ─ Market ▾ ─ Timeframe ▾ ─ Replay time ─ Live status ─ Account ┐
├ Drawing tools ─ Indicators ─ Undo ─ Redo ─ Save layout ─ Theme ─ Explain ┤
│                                                                         │
│  Chart canvas (resizable)                         Evidence sidebar      │
│  candles, indicator overlays, drawings            structure / zones     │
│  and timeline                                      analogs / quality     │
│                                                                         │
├ watchlist / saved layouts / widget visibility ─────────────── disclaimer┤
```

- Symbol and timeframe controls use values returned by `GET /symbols`, but must not imply local data exists merely because a timeframe is configured.
- The primary chart uses historical closed candles from `GET /candles`; optional Binance live updates are visually distinguished and never mutate historical evidence.
- The evidence sidebar includes market structure, zones, analog summary, data quality, source, UTC as-of, dataset version and disclaimer.
- Explain invokes backend-provided text only.
- Evidence widgets can be added, removed, resized, reordered and hidden. Preserve a clear route back to a useful default layout.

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
- Store a user's active indicator set and parameters per symbol/timeframe, with safe defaults for signed-out demo use.

### 3. Model Lab

- Compare validation-only metrics and confidence intervals.
- Show the current model prediction, model family/version, dataset version, as-of time, horizon, calibration note and feature-driver evidence.
- Make it explicit that probabilities are uncalibrated research estimates unless the API says otherwise, and are not trading advice.
- Never display locked test-set results as validation or trigger training from the UI.
- Predictions currently require the primary `1h` timeframe. Explain that limit in the UI.

### 4. Account and settings

- Sign in, first-admin bootstrap when applicable, account identity and sign out.
- Admins can create user accounts using the existing admin API.
- Settings include themes, chart preferences, indicator sets and layouts, saved per user.
- Clearly show when a preference is only local/unsaved or when an API save fails. Never store credentials or tokens in mock fixtures.

### 5. Replay

- Select a local-time input but send an ISO-8601 UTC instant to the API.
- Historical endpoints accept `end` for candle/feature ranges and `t` for point-in-time evidence, zones, analogs, explanation and prediction.
- Replay uses closed candles only and disables live candle updates. Show replay time, data source and dataset version.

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
