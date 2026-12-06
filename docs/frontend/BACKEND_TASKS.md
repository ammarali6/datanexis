# Backend Tasks for the DATANEXIS Frontend

**Status:** Planning only. No backend code is changed by this document.
**Contract:** See [API_CONTRACT.md](API_CONTRACT.md). When Antigravity discovers additional needs, record them in `docs/frontend/BACKEND_REQUESTS.md`; do not implement them in the backend.

## Current backend capability

Existing APIs provide historical candles and a fixed feature table, zones, historical analogs, full evidence, deterministic evidence explanation, model prediction/validation, symbols/timeframes, health, local authentication, account export/deletion, and owner-scoped JSON data. See the contract for all routes and current auth behavior.

The current React UI opens Binance live kline streams in the browser. There is no backend live-candle WebSocket. The backend is the source of historical data and calculated evidence. The configured 5m timeframe does not guarantee local 5m data is installed.

## Required backend work

### B1. Indicator registry

- Add a typed, versioned backend registry for supported indicators, display labels/descriptions, valid parameter schemas/defaults, output IDs, units, render hints and pane/overlay compatibility.
- Initial requested indicators: EMA 20/50, RSI 14, MACD, Bollinger Bands, ATR and Volume. Confirm feature formulas/parameters against `docs/protocol.md` and `docs/feature_manifest.md`; these documents win over frontend expectations.
- Reject unknown IDs, invalid parameter values and unsupported output combinations with explicit 4xx responses.
- Use existing causal feature computations where equivalent. Do not calculate from live/forming candles.

### B2. Selected indicator series endpoint

- Implement proposed `POST /indicators/series` as in `API_CONTRACT.md`.
- Accept symbol, timeframe, bounded result limit, optional UTC `end`, indicator IDs/instance IDs and validated parameters.
- Return UTC timestamp-aligned numeric series with null warm-up values, dataset version and as-of metadata.
- Test that values are invariant to appending future candles, selected outputs match the documented formulas, and unknown/missing datasets fail explicitly.
- Respect API row limits and avoid recalculating the entire dataset unnecessarily.

### B3. Backend-generated indicator explanations

- Extend deterministic, reviewed templates through proposed `POST /explain/indicators`.
- Compute readings on the backend, validate every numeric value against the computed response, and produce plain-language text only. No frontend-authored claims or LLM generation.
- Add safe fallback behavior and tests for fabricated numbers, missing fields, unsupported indicator IDs and trading-advice wording.

### B4. Per-user indicator-set persistence

- Add `indicator_sets` to the account data schema or provide an equivalent typed user-scoped API.
- Preserve existing owner isolation, 256 KiB item limit, JSON validation and preference/layout semantics.
- Store active indicator configs per user and symbol/timeframe; validate configs against the registry when read/write.
- Existing generic account storage already handles `preferences`, `drawings`, `layouts`, `watchlists`, `notes` and `reading_history`; do not duplicate it without a need.

### B5. Data availability and live-data boundary

- Provide a reliable indication of local history coverage so the UI can distinguish a configured timeframe from an installed dataset. Until then, handle `/candles` 404 without fake data.
- Keep the public Binance Spot WebSocket browser-only unless product/security review asks for a backend relay. Live candles are display-only and must never mutate historical candles/evidence.
- Confirm every intended timeframe has appropriate data before claiming support; the latest audit found local 5m history absent.

## Non-goals

- Do not train or tune models as part of frontend work.
- Do not access or rerun the locked final test.
- Do not introduce paid market-data services, credentials in the browser, trading execution or public registration.
- No backend source changes are authorized by the Antigravity prompt; requirements discovered during UI implementation belong in `BACKEND_REQUESTS.md`.

## Backend acceptance checklist for a later approved backend phase

- [ ] Registry schema is OpenAPI-documented and versioned.
- [ ] Indicator series endpoint supports all initial indicators and validates parameters.
- [ ] Causal/truncation tests pass for each indicator output.
- [ ] Replay and missing-history cases return deterministic as-of/errors.
- [ ] Explain endpoint returns backend text only with numeric/advice validation.
- [ ] Account indicator-set storage is owner-scoped and tested for cross-user isolation.
- [ ] `pytest` passes and frontend contract fixtures are updated from actual schemas.
