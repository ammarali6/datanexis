# Backend Requests from DATANEXIS Frontend

**Status:** Open requests for a future approved backend phase. No backend code, migrations, or configuration have been modified by the frontend implementation.
**Reference Contract:** [API_CONTRACT.md](API_CONTRACT.md)
**Frontend Usage:** While these endpoints are unimplemented, the frontend consumes them via explicit development-only mock fixtures (`VITE_USE_MOCKS=true`) and displays an explicit unavailable/unimplemented notice in live API mode.

---

## BR-1: Indicator Registry (`GET /indicators`)

### Requirement
Provide a versioned, server-owned registry of supported technical indicators, parameter schemas/bounds, defaults, and output rendering metadata.

### Proposed Contract
- **Endpoint:** `GET /indicators` (unauthenticated, read-only)
- **Response (`IndicatorRegistryResponse`):**
  ```json
  {
    "schema_version": "1",
    "indicators": [
      {
        "id": "ema",
        "name": "Exponential Moving Average",
        "description": "Backend-computed EMA over closed candles.",
        "parameters": [
          { "id": "period", "type": "integer", "default": 20, "min": 1, "max": 500 }
        ],
        "outputs": [
          { "id": "value", "name": "EMA", "render": "line", "placement": "overlay", "unit": "price" }
        ]
      }
    ]
  }
  ```
- **Initial requested indicators:** `ema` (e.g. 20/50), `rsi` (14), `macd`, `bollinger` (20, 2.0), `atr` (14), `volume`.

### Rationale
The existing `GET /features` endpoint returns a fixed table of precomputed columns without selectable parameters, schema bounds, or MACD. Frontend code is forbidden from defining authoritative indicator schemas or formulas.

### Acceptance Tests
1. `GET /indicators` returns `200` with `schema_version` and valid `IndicatorDefinition` items matching `API_CONTRACT.md`.
2. Parameter defaults and min/max bounds align with `docs/protocol.md` and `docs/feature_manifest.md`.
3. OpenAPI schema reflects `IndicatorRegistryResponse`.

---

## BR-2: Configurable Indicator Series (`POST /indicators/series`)

### Requirement
Compute and return timestamp-aligned indicator series over closed historical candles for user-selected indicator instances and validated parameters.

### Proposed Contract
- **Endpoint:** `POST /indicators/series` (unauthenticated, read-only)
- **Request (`IndicatorSeriesRequest`):**
  ```json
  {
    "symbol": "BTC/USDT",
    "timeframe": "1h",
    "limit": 500,
    "end": "2026-11-28T21:00:00Z",
    "indicators": [
      { "id": "ema", "instance_id": "ema-fast", "params": { "period": 20 } },
      { "id": "rsi", "instance_id": "rsi-main", "params": { "period": 14 } }
    ]
  }
  ```
- **Response (`IndicatorSeriesResponse`):** UTC timestamp-aligned points per requested `instance_id` and `output_id`, with `null` during warm-up periods, `as_of`, and `dataset_version`.

### Rationale
Allows the Indicators dialog to support adding multiple instances (e.g., EMA 20 and EMA 50), configuring parameters, and plotting overlays/sub-panes without running indicator math in the browser.

### Acceptance Tests
1. Unknown indicator IDs or out-of-range parameters return HTTP `422` with structured `detail`.
2. Missing symbol/timeframe partitions (such as absent `5m` data) return HTTP `404` without fabricated points.
3. Causal truncation test: appending future candles after `end` does not change any returned point at or before `end`.
4. Warm-up candles return `null` values; timestamps strictly match closed `GET /candles` timestamps in UTC.

---

## BR-3: Backend-Generated Indicator Explanations (`POST /explain/indicators`)

### Requirement
Return deterministic, backend-authored plain-language explanations for the currently selected indicator instances at an `as_of` UTC instant.

### Proposed Contract
- **Endpoint:** `POST /explain/indicators` (unauthenticated, read-only)
- **Request (`IndicatorExplanationRequest`):**
  `{ symbol, timeframe, as_of?, indicators: IndicatorSelection[] }`
- **Response (`IndicatorExplanationResponse`):**
  `{ symbol, timeframe, as_of, sections: [{ indicator_id, text }], disclaimer }`

### Rationale
The frontend must not author analytical claims or interpret indicator readings client-side. Existing `GET /explain` covers only the fixed evidence snapshot.

### Acceptance Tests
1. Valid request returns deterministic section text per indicator with educational disclaimer and zero trading-advice phrasing.
2. Numeric claims in `text` match computed readings from `POST /indicators/series`.
3. Invalid indicator IDs/params return `422`; missing market partition returns `404`.

---

## BR-4: Per-User `indicator_sets` Account Storage Category (implemented)

**Status:** Implemented in the v0.50 persistence phase using the existing
generic account-data routes and storage table. No database migration was needed.
Focused account API tests pass for owner isolation, CRUD/export, malformed JSON,
and the 256 KiB limit.

### Requirement
Allow authenticated users to save, list, and delete named indicator configurations via `/account/data/indicator_sets/{item_id}` (and include `indicator_sets` in `GET /account/export`).

### Contract
- `DataCategory` includes `"indicator_sets"` in `backend/app/schemas/auth.py`.
- Existing generic routes enforce owner isolation, `item_id` validation (`^[A-Za-z0-9._:-]+$`), and the 256 KiB JSON payload limit.
- `GET /account/export` includes the category in its `data` object; account deletion continues to cascade its rows.

### Implementation notes
The category accepts generic JSON payloads. Semantic validation of indicator IDs and parameters is deferred until the indicator registry API is implemented; clients must not assume the stored payload has been validated against a registry.

### Acceptance Tests
1. `PUT /account/data/indicator_sets/BTCUSDT-1h` saves per-user indicator configs and returns `200`.
2. User A cannot read, overwrite, or delete User B's `indicator_sets`.
3. `GET /account/export` includes `data.indicator_sets`.

---

## BR-5: Historical Partition Availability Metadata

### Requirement
Expose which `(symbol, timeframe)` combinations actually have installed local historical datasets (as opposed to merely being configured in `config/settings.yaml`, such as `5m` which currently returns `404`).

### Proposed Contract
- Extend `GET /symbols` (or add `GET /symbols/availability`) with installed partition metadata (`available_timeframes` per symbol, earliest/latest closed UTC timestamp, `dataset_version`).

### Rationale
Prevents the UI from having to trigger `404` requests to discover whether `5m` data is installed locally while keeping `404` handling intact.

### Acceptance Tests
1. Returns `15m`, `1h`, `4h`, `1d` as available and `5m` as unavailable when `data/cleaned/*/5m` is absent.
2. Reflects actual closed-candle bounds without exposing internal filesystem paths.
