# Backend Requests from DATANEXIS Frontend

**Status:** BR-1, BR-2, BR-3, BR-5 and BR-6 are implemented in the current backend. BR-4's local account storage is historical and superseded. BR-7's Supabase auth boundary and RLS schema are implemented on `feature/supabase-auth`; live project setup and two-user RLS verification remain pending.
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

## BR-4: Per-User `indicator_sets` Account Storage Category (legacy implementation superseded)

**Historical status:** Implemented on the release branch using generic local
account routes. That storage path is retired by BR-7; the current implementation
uses the Supabase `indicator_sets` table with RLS. The former `/account/*`
routes are not registered, and account export/deletion have not been migrated.

### Requirement
Allow authenticated users to save, list, and delete named indicator configurations per symbol/timeframe.

### Contract
- Current implementation uses Supabase `indicator_sets`, `user_id`, item ID and market fields. RLS scopes rows to `auth.uid()` and JSON is limited to 256 KiB.
- The frontend validates selected configurations against `GET /indicators` before applying them.

### Implementation notes
Do not treat a saved configuration as validated solely because it is stored. Indicator ID and parameter validation comes from the backend registry and series endpoints.

### Acceptance Tests
1. Supabase upsert/list/delete is scoped to the active user's `indicator_sets` rows.
2. RLS prevents User A from reading, overwriting, or deleting User B's rows.
3. Account export is not currently implemented.

---

## BR-5: Historical Partition Availability Metadata (implemented)

**Status:** Implemented by `GET /symbols/availability` in `backend/app/api/routes.py`.

### Contract
- Reports per-symbol available timeframes, first/last closed-candle timestamps, dataset version when present, and the validation cutoff.
- Missing partitions return `available: false` with null bounds. Bounds describe candle-close times and cannot exceed the cutoff.
- The endpoint inspects only configured monthly paths through validation and does not expose local filesystem paths. Availability does not promise continuity.

### Acceptance Tests
1. Reports configured symbols/timeframes and actual installed history without changing `GET /symbols`.
2. Returns null bounds for absent history without exposing paths.
3. A synthetic later-month sentinel verifies it never opens a post-validation partition.

---

## BR-6: Historical Volume-Profile Reaction Summary (implemented)

**Status:** Implemented by `GET /levels/profile/reactions` in
`backend/app/api/routes.py` and `backend/app/services/profile_reactions.py`.
Focused tests cover causal as-of truncation, warmup reset after gaps, first-touch
side, target/invalidation ordering, ambiguous same-bar outcomes, timeouts, and
the typed route response.

### Contract
- Query: `symbol`, `timeframe` (`4h` or `1d`), optional `t`, `lookback_days`
  (7–365, default 30), `bin_count` (12–200, default 48), and
  `value_area_fraction` (0.5–0.9, default 0.70).
- Response includes effective closed-candle `as_of`, dataset version,
  candidate/eligible/excluded snapshot counts, and separate POC/VAH/VAL
  summaries with no-touch, touch, positive, negative, unresolved, resolved
  sample count, positive rate, Wilson bounds, and evidence status.
- Rates and intervals are null below 30 resolved touches. The resolved rate is
  descriptive because rolling source windows overlap; unresolved and no-touch
  counts do not enter its denominator.
- Uses closed training/validation history and protocol v1.2; no model artifact
  or locked-test read is involved.

---

## BR-7: Supabase Authentication and RLS User Storage (implemented; live setup pending)

**Status:** Source implementation is present on `feature/supabase-auth`. No
Supabase credentials were available in this checkout, so no live signup,
email, Postgres write, or cross-user project check has been run.

### Implemented boundary
- Frontend Supabase Auth supports signup, email-confirmation redirect/resend,
  login, password recovery, logout, a 60-second email cooldown, and an optional
  Turnstile site-key hook. Missing client configuration is explicit and fails
  closed.
- FastAPI verifies asymmetric Supabase access tokens through the public JWKS,
  checking signature, expiry, issuer, `authenticated` audience, subject and
  role. `/explain`, `/explain/indicators`, `/model/predict`, and
  `/model/validation` require a valid bearer token. Market-data routes remain
  public. HS256 is unsupported.
- Supabase RLS tables cover profiles, preferences, drawings, indicator sets,
  layouts, watchlists and notes. Frontend queries include the current user ID;
  database policies using `auth.uid()` are the actual access boundary.
- The former FastAPI `/auth/*` and `/account/*` routes are not registered.
  Their legacy local service and migrations remain inactive; do not re-enable
  or migrate them as part of Supabase setup. Reading history, account export,
  and account deletion have not been migrated.
- Setup, dashboard steps, and manual two-user SQL checks are documented in
  [`SUPABASE_SETUP.md`](../SUPABASE_SETUP.md). The SQL test rolls back its
  writes. No service-role key or database password is needed by the apps.

### Automated checks
1. Offline generated RSA/JWKS tests cover valid, expired, tampered,
   wrong-issuer, wrong-audience, wrong-role, missing-token, missing-config, and
   JWKS-outage behavior.
2. Frontend tests mock Supabase Auth and RLS client responses; they never use a
   real project credential or claim to verify live project isolation.
3. Manually run the documented RLS script using two disposable test accounts
   and verify signup, email, saved data and protected endpoints before release.
