# DATANEXIS Frontend API Contract

**Base URL:** `http://127.0.0.1:8000` locally. Vite currently proxies browser requests from `/api/*` to the backend without the `/api` prefix.
**Auth:** protected routes use `Authorization: Bearer <access_token>`.
**Status:** `EXISTS` means implemented in the current FastAPI app; `TO BUILD` is a proposed contract only. Do not call a proposed route as if it exists.
**Causality:** market timestamps are UTC candle-open times. Evidence and indicator rows must use closed candles. Local 5m history may be absent and currently can return 404.

## Current endpoint inventory

All examples use JSON over HTTP. `<token>` is a placeholder, never a fixture secret.

| Status | Method and path | Auth | Request/example | Response |
|---|---|---|---|---|
| EXISTS | `GET /health` | No | `GET /health` | `HealthResponse` |
| EXISTS | `GET /symbols` | No | `GET /symbols` | `SymbolsResponse` with configured symbols/timeframes |
| EXISTS | `GET /candles` | No | `GET /candles?symbol=BTC%2FUSDT&timeframe=1h&limit=500&end=2025-06-30T12:00:00Z` | `RowsResponse<Candle>`; 404 if local partition is missing |
| EXISTS | `GET /statistics/daily` | No | `GET /statistics/daily?symbol=BTC%2FUSDT&t=2025-06-30T12:00:00Z&target_atr=1` | `DailyStatisticsResponse`; descriptive closed-1h statistics, capped at the configured validation end |
| EXISTS | `GET /bias/daily` | No | `GET /bias/daily?symbol=BTC%2FUSDT&t=2025-06-30T00:00:00Z` | `DailyBiasResponse`; validation baselines and explicit no-retained-model state; no fabricated prediction |
| EXISTS | `GET /bias/check` | No | `GET /bias/check?symbol=BTC%2FUSDT&direction=long&entered_at=2024-06-30T12:00:00Z&entry_price=60000` | `BiasCheckResponse`; entered idea path, ATR target/invalidation outcome, and prior same-session comparison |
| EXISTS | `GET /features` | No | `GET /features?symbol=BTC%2FUSDT&timeframe=1h&limit=500&end=2025-06-30T12:00:00Z` | `RowsResponse<FeatureRow>`; fixed precomputed feature set, not a selectable registry |
| EXISTS | `GET /zones` | No | `GET /zones?symbol=BTC%2FUSDT&timeframe=1h&t=2025-06-30T12:00:00Z` | `ZonesResponse` |
| EXISTS | `GET /levels/key` | No | `GET /levels/key?symbol=BTC%2FUSDT&t=2025-06-30T12:00:00Z&include_optional_fibonacci=true` | `KeyLevelsResponse`; confirmed daily pivots, reference levels, and labelled Fibonacci levels |
| EXISTS | `GET /levels/profile` | No | `GET /levels/profile?symbol=BTC%2FUSDT&timeframe=4h&t=2025-06-30T12:00:00Z&lookback_days=30` | `VolumeProfileResponse`; deterministic OHLCV range profile with source coverage |
| EXISTS | `GET /analogs` | No | `GET /analogs?symbol=BTC%2FUSDT&timeframe=1h&t=2025-06-30T12:00:00Z` | `AnalogsResponse` |
| EXISTS | `GET /fractals` | No | `GET /fractals?symbol=BTC%2FUSDT&timeframe=1h&t=2025-06-30T12:00:00Z` | `FractalsResponse`; validation-capped, ATR-scaled historical paths with outcome groups |
| EXISTS | `GET /evidence` | No | `GET /evidence?symbol=BTC%2FUSDT&timeframe=1h&t=2025-06-30T12:00:00Z` | `EvidenceResponse` |
| EXISTS | `GET /explain` | No | `GET /explain?symbol=BTC%2FUSDT&timeframe=1h&t=2025-06-30T12:00:00Z&include_context=true` | `ExplanationResponse`; deterministic sections/glossary; 1h can include validated statistics, key levels, and daily-bias research status |
| EXISTS | `GET /model/predict` | No | `GET /model/predict?symbol=BTC%2FUSDT&timeframe=1h&family=gru_ensemble&t=2025-06-30T12:00:00Z` | `ModelPrediction`; supported timeframe is primary `1h`; artifacts must be installed locally |
| EXISTS | `GET /model/validation` | No | `GET /model/validation?symbol=BTC%2FUSDT` | `ModelValidation`; validation data only |
| EXISTS | `POST /auth/bootstrap` | No; one time | `POST /auth/bootstrap` with `BootstrapAdminRequest` | `UserResponse`, status 201; 409 after first account; requires configured bootstrap token |
| EXISTS | `POST /auth/admin/users` | Admin | `POST /auth/admin/users` with `CredentialsRequest` | `UserResponse`, status 201 |
| EXISTS | `POST /auth/login` | No | `POST /auth/login` with `CredentialsRequest` | `AuthTokens` |
| EXISTS | `POST /auth/refresh` | No | `POST /auth/refresh` with `RefreshRequest` | Rotated `AuthTokens` |
| EXISTS | `POST /auth/logout` | Bearer | `POST /auth/logout` | 204 |
| EXISTS | `GET /auth/me` | Bearer | `GET /auth/me` | `UserResponse` |
| EXISTS | `DELETE /auth/me` | Bearer | `DELETE /auth/me` with `DeleteAccountRequest` | 204; last active admin is protected |
| EXISTS | `GET /account/export` | Bearer | `GET /account/export` | `AccountExport` for current user |
| EXISTS | `GET /account/data/{category}` | Bearer | `GET /account/data/drawings` | `AccountDataList` for current user |
| EXISTS | `PUT /account/data/{category}/{item_id}` | Bearer | `PUT /account/data/layouts/default` with `AccountDataWrite` | `AccountDataItem`; JSON payload maximum 256 KiB |
| EXISTS | `DELETE /account/data/{category}/{item_id}` | Bearer | `DELETE /account/data/drawings/BTCUSDT-1h` | 204 or 404 |
| TO BUILD | `GET /indicators` | No | `GET /indicators` | `IndicatorRegistryResponse`; definitions, parameters and output metadata |
| TO BUILD | `POST /indicators/series` | No | `POST /indicators/series` with `IndicatorSeriesRequest` | `IndicatorSeriesResponse`; backend-computed series for requested IDs/configs |
| TO BUILD | `POST /explain/indicators` | No | `POST /explain/indicators` with `IndicatorExplanationRequest` | `IndicatorExplanationResponse`; deterministic backend-only explanatory text |
| EXISTS | Account data category `indicator_sets` | Bearer | `GET/PUT/DELETE /account/data/indicator_sets/{item_id}` | Reuses owner-scoped generic account-data shapes; payload maximum 256 KiB; included in account export |

### Full TradingView chart (external widget, not a DATANEXIS API)

The separate **Full TradingView chart** tab embeds the free Advanced Chart
widget from `https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js`.
The only values it receives from DATANEXIS are the selected symbol
(`BINANCE:BTCUSDT` or `BINANCE:ETHUSDT`), the mapped interval
(`5m/15m/1h/4h/1d` to `5/15/60/240/D`), and light/dark display theme. Keep
TradingView's attribution, branding and side drawing toolbar visible, and show
the exact label `TradingView chart for free exploration. Not part of the Datanexis evidence.`
Send no DATANEXIS data to the widget and read no widget output into DATANEXIS.
On script failure, show an unavailable state. Review current widget terms before
final release; see `THIRD_PARTY_NOTICES.md`.

### `GET /fractals` (implemented)

- The endpoint is limited to the configured primary timeframe (currently 1h) and
  uses `load_analysis_features`, which caps the cutoff at `val_end + 1 day` and
  selects only derived monthly partitions through validation. It does not open
  a post-validation or locked-test partition.
- The current defaults use the last 48 closed 1h closes and a 24-candle
  historical path. Query and candidate windows must be complete and gap-free;
  each candidate's full 24-candle path must end before the query window begins.
  Selected candidate segments are at least 72 candles apart.
- Similarity is the root-mean-square Euclidean distance between independently
  z-normalized close windows. Each outcome group returns its count and status,
  plus q25, median and q75 paths. Groups below 30 analogs are marked
  `insufficient_evidence`.
- Each analog path is normalized by ATR(14) at its historical start; returned
  `price` coordinates are already mapped by the backend to the query close and
  ATR. The response label says these are historical analog estimates, not
  forecasts. The frontend renders the values and does not calculate paths.
- No learned path model or DTW comparison is included in this baseline route.
  A validation-based method comparison or training job remains separately
  gated.

### `GET /statistics/daily` (implemented)

- Query: required `symbol`; optional `t` (UTC as-of cutoff),
  `min_volatility_pct`, `max_volatility_pct`, and `target_atr` (default `1.0`,
  greater than zero and at most `5`). The minimum and maximum filters are
  inclusive and must be nonnegative and ordered.
- Source timeframe is fixed to 1h. Only complete UTC days with 24 expected
  closed hourly candles are counted. Partial days and days with missing hours
  are excluded; no candles are synthesized.
- The service clamps `t` to `val_end + 1 day` and selects monthly files only
  through `val_end`. It does not open a partition from the locked test period.
- Volatility filters use the mean true range of the previous 14 consecutive
  complete daily candles divided by the prior close, in percent. Open-to-range
  distances and target levels use that same prior-only average true range.
- `target_atr` is the multiplier from the daily open. A target is timestamped
  at the close of the first 1h candle that crosses it; intrabar order is not
  inferred. Session boundaries are Asia 00:00–08:00, London 08:00–13:00, New
  York 13:00–21:00, and remainder 21:00–24:00 UTC.
- Every event-rate object reports `n` and `events`. When `n < 30`, `rate` and
  Wilson interval fields are null and `status` is `insufficient_evidence`.
  Breakdowns are descriptive and include a multiple-comparison warning.
- Missing local partitions return 404; invalid filter bounds, future `t`, or an
  unsupported target multiplier return 422. The response includes the effective
  closed-candle `as_of`, dataset version, included date range, exclusions,
  educational disclaimer, and filter definitions.

### `GET /levels/key` and `GET /levels/profile` (implemented)

- Both routes use the shared train+validation-only history loader. They clamp
  `t` at `val_end + 1 day`, read only month partitions through `val_end`, and
  return the effective closed-candle `as_of` and dataset version.
- `/levels/key` uses closed 1h bars. It returns the UTC-day P1/P2 sequence
  (P1 first confirmed pivot; P2 next opposite-type pivot), previous completed
  UTC week/month high-low-close with source completeness flags, the latest
  confirmed swing high/low, and Fibonacci levels from the latest confirmed
  opposite-pivot pair in a gap-free segment. Default ratios are 0.500, 0.618,
  and 0.750. `include_optional_fibonacci=true` adds 0.236, 0.382, and 0.786.
- A P1/P2 zone is the full high-low range of its source pivot candle; the
  payload retains the pivot time and time its confirmation became available.
- Each reference level has an ID, type, display label, price, UTC source range,
  source label, completeness flag, and availability time. The frontend can
  toggle reference `level_type` groups, P1/P2, and individual Fibonacci ratios;
  it must not calculate levels.
- `/levels/profile` accepts only `timeframe=4h` or `1d`. Defaults: trailing 30
  days, 48 bins, and 70% value area. Valid bounds are 7–365 days, 12–200 bins,
  and value-area fraction 0.5–0.9. Candle volume is allocated proportionally
  over each OHLC high-low range; response includes every bin, POC/VAH/VAL, up to
  three local high/low volume nodes, source-volume conservation and expected,
  missing, and actual candle counts with a completeness flag. This is an OHLCV
  approximation, not trade-level volume.
- Missing timeframe partitions return 404. Unsupported profile timeframes,
  invalid bounds, and future `t` return 422. Partial period coverage is reported
  rather than silently filled.

### `GET /bias/daily` and `GET /bias/check` (implemented)

- Both endpoints load closed 1h candles with the shared train+validation-only
  loader. The caller's time is capped at `val_end + 1 day`; no partition after
  `val_end` is opened. The response includes the dataset version and effective
  closed-candle `as_of`.
- `/bias/daily` labels a complete UTC day bullish when close is above open and
  bearish otherwise, including an exactly flat day. Its one-day features use
  only complete daily candles closed before that day: prior 1/3/7-day returns,
  prior 14-day ATR percentage, prior-day range percentage and direction, and
  known UTC weekday/month. Feature windows reset at a missing/incomplete day.
- The daily endpoint reports the training bullish rate and validation accuracy
  for a majority-class baseline fitted from training labels, plus validation
  accuracy for a previous-day direction persistence baseline. Baseline metrics
  include N, a 95% Wilson interval, and a deterministic seven-observation
  moving-block 95% bootstrap interval when N >= 30. The unique validation dates
  split chronologically: the first half is
  reserved for model calibration and the later half is the untouched evaluation
  interval. The API's baseline accuracy metrics use that later evaluation
  interval. At least 60 validation dates are required for this split. No
  daily-bias model met the predeclared retention rule in the Colab validation
  experiment. `model_status` remains `not_trained`, and
  `prediction_probability_bullish` is `null` because no qualifying artifact was
  retained or integrated.
  The UI must show this as unavailable, never as a zero-probability prediction.
- `/bias/check` requires `direction`, an exact UTC 1h candle-open timestamp
  `entered_at`, and positive `entry_price`. Defaults are a 1 ATR favorable
  target, 1 ATR adverse invalidation, and 24 hourly bars. ATR is the mean true
  range of the preceding 14 closed 1h candles and requires a gap-free sequence
  through the entry candle; the candle at `entered_at` begins the observed
  path. The API reports first target or
  invalidation touch, close time, bars observed, and favorable/adverse
  excursions in ATR units.
- If one hourly candle touches both target and invalidation, the outcome is
  `ambiguous_same_bar`. A missing timestamp stops path inference and returns
  `data_gap`; a fully observed horizon without either touch is `unresolved`,
  while a shorter available path is `in_progress`. Missing ATR history returns
  `insufficient_history`. No intrabar ordering is inferred.
- The comparison uses prior fully observed hourly examples, entered at each
  candle's open price, in the same fixed UTC session (Asia 00:00-08:00, London
  08:00-13:00, New York 13:00-21:00, remainder 21:00-24:00), with the same
  direction, ATR multipliers, and resolution horizon. Only
  target/invalidation-resolved examples form its target-rate denominator;
  ambiguous, unresolved and gap cases are reported separately. The target rate
  includes Wilson and deterministic 1,000-replicate bootstrap intervals when
  the resolved sample count reaches 30. It is a descriptive session baseline,
  not a personalized recommendation. Ideas are
  not persisted by these endpoints; owner-scoped idea history belongs to the
  later persistence phase.
- `entered_at` must be within the approved train/validation range and aligned
  to an hourly candle open. Unknown symbols return 404; invalid timestamps,
  values, bounds, or locked test-period requests return 422.

### `GET /explain` (implemented)

- The endpoint builds explanations from the selected closed-candle evidence.
  For `timeframe=1h`, `include_context=true` (the default) also builds the
  matching daily statistics, key-level/Fibonacci, and daily-bias payloads at
  the same symbol and `as_of`. Other timeframes remain evidence-only. Pass
  `include_context=false` to skip those additional 1h summaries.
- The templates report validated values from the payloads, with a numeric
  allow-list check across every section. A malformed or mismatched context
  returns the safe explanation fallback. Unavailable daily model output is
  stated as unavailable; the endpoint does not generate a bias probability.
- Static glossary definitions explain terms such as Wilson intervals,
  Fibonacci retracements, and validation baselines. A forbidden-advice wording
  check and the educational disclaimer remain in force.

### Auth and saved-data details

- Credential constraints currently are username 3–32 chars `[A-Za-z0-9._-]+`, password 12–128 chars. Bootstrap token is 32–512 chars.
- Login returns short-lived access and rotating refresh tokens. On an authenticated 401, attempt one refresh, then clear the session and show sign-in.
- Account-data categories currently accepted are `preferences`, `drawings`, `layouts`, `watchlists`, `notes`, `reading_history`, and `indicator_sets`.
- `preferences` supports the single item ID `default`; all account data is private to the authenticated user. Never persist one user's data into another user's mock or browser state.
- `GET /account/export` currently returns `{ username, role, preferences, data }`; `data` contains arrays keyed by `drawings`, `layouts`, `watchlists`, `notes`, `reading_history`, and `indicator_sets`.
- `indicator_sets` uses generic JSON storage. Its item ID and size limits and owner scoping match other saved categories; semantic validation against an indicator registry awaits that registry API.

## Proposed indicator endpoints

The following are requests to the backend team, not implemented routes.

### `GET /indicators`

Returns only server-supported, versioned indicator definitions. Example:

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

### `POST /indicators/series`

Request example:

```json
{
  "symbol": "BTC/USDT",
  "timeframe": "1h",
  "limit": 500,
  "end": "2024-06-30T12:00:00Z",
  "indicators": [
    { "id": "ema", "instance_id": "ema-fast", "params": { "period": 20 } },
    { "id": "rsi", "instance_id": "rsi-main", "params": { "period": 14 } }
  ]
}
```

Response example:

```json
{
  "symbol": "BTC/USDT",
  "timeframe": "1h",
  "as_of": "2024-06-30T12:00:00Z",
  "dataset_version": "example-dataset",
  "series": [
    {
      "indicator_id": "ema",
      "instance_id": "ema-fast",
      "outputs": [
        { "output_id": "value", "points": [{ "timestamp": "2024-06-30T11:00:00Z", "value": 100.0 }] }
      ]
    }
  ]
}
```

Contract rules: validate IDs and parameters against the registry, reject unknown/out-of-range configs, use closed candles only, return UTC timestamps aligned with candles, include nulls for warm-up periods, and return source/version/as-of metadata. Missing history should be an explicit 404, never synthetic output.

### `POST /explain/indicators`

Request example:

```json
{
  "symbol": "BTC/USDT",
  "timeframe": "1h",
  "as_of": "2024-06-30T12:00:00Z",
  "indicators": [{ "id": "rsi", "instance_id": "rsi-main", "params": { "period": 14 } }]
}
```

Response example:

```json
{
  "symbol": "BTC/USDT",
  "timeframe": "1h",
  "as_of": "2024-06-30T12:00:00Z",
  "sections": [{ "indicator_id": "rsi", "text": "..." }],
  "disclaimer": "For educational use only. This dashboard presents historical calculations and is not financial advice."
}
```

Text must be generated by backend deterministic templates over validated backend readings, not an LLM or frontend-authored interpretation. It must avoid trade advice and unsupported numbers.

## TypeScript contracts

These are frontend-facing shapes. Keep existing API types compatible; tighten types only when verified against FastAPI schemas.

```ts
export type Timeframe = "5m" | "15m" | "1h" | "4h" | "1d";
export type UserRole = "admin" | "user";
export type AuthTokens = {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
};
export type UserResponse = { id: number; username: string; role: UserRole };
export type CredentialsRequest = { username: string; password: string };
export type BootstrapAdminRequest = CredentialsRequest & { bootstrap_token: string };
export type RefreshRequest = { refresh_token: string };
export type DeleteAccountRequest = { password: string };
export type HealthResponse = { status: string };
export type SymbolsResponse = { symbols: string[]; timeframes: Timeframe[] };
export type Candle = {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};
export type RowsResponse<T> = {
  symbol: string;
  timeframe: Timeframe;
  as_of: string;
  rows: T[];
};
export type FeatureRow = Candle & Record<string, string | number | boolean | null>;
export type Zone = {
  lower: number;
  upper: number;
  touch_count: number;
  last_touch_time: string | null;
  type: string;
};
export type ZonesResponse = {
  symbol: string;
  timeframe: Timeframe;
  as_of: string;
  zones: Zone[];
};
export type Analog = {
  timestamp: string;
  distance: number;
  forward_return: number;
  outcome: string;
  is_up: boolean;
};
export type AnalogsResponse = {
  symbol: string;
  timeframe: Timeframe;
  as_of: string;
  summary: {
    n: number;
    up_share: number | null;
    ci_low: number | null;
    ci_high: number | null;
    median_forward_return: number | null;
    status: string;
    nearest_analog_timestamps: string[];
  };
  analogs: Analog[];
};
export type FractalPathPoint = {
  step: number;
  timestamp: string;
  atr_multiple: number;
  price: number;
};
export type FractalDistributionPoint = {
  step: number;
  timestamp: string;
  median_atr_multiple: number;
  q25_atr_multiple: number;
  q75_atr_multiple: number;
  median_price: number;
  q25_price: number;
  q75_price: number;
};
export type FractalAnalog = Analog & { path: FractalPathPoint[] };
export type FractalOutcomeGroup = {
  outcome: "up" | "down";
  n: number;
  status: "ok" | "insufficient_evidence";
  path: FractalDistributionPoint[];
};
export type FractalsResponse = {
  schema_version: string;
  dataset_version: string;
  symbol: string;
  timeframe: Timeframe;
  as_of: string;
  method: "z_normalized_close_window_euclidean";
  window_candles: number;
  horizon_candles: number;
  status: "ok" | "insufficient_evidence";
  summary: AnalogsResponse["summary"];
  analogs: FractalAnalog[];
  outcome_groups: FractalOutcomeGroup[];
  label: string;
  disclaimer: string;
  unavailable_reason: string | null;
};
export type RateStatistic = {
  n: number;
  events: number;
  rate: number | null;
  ci_low: number | null;
  ci_high: number | null;
  status: "ok" | "insufficient_evidence";
};
export type PeriodStatistic = {
  period: string;
  n: number;
  bullish_close: RateStatistic;
};
export type HourStatistic = { hour_utc: number; occurrence: RateStatistic };
export type SessionStatistic = {
  session: string;
  start_hour_utc: number;
  end_hour_utc: number;
  daily_high: RateStatistic;
  daily_low: RateStatistic;
};
export type DailyPivotPoint = {
  label: "P1" | "P2";
  pivot_type: "high" | "low";
  price: number;
  zone_lower: number;
  zone_upper: number;
  zone_definition: "pivot_candle_high_low";
  pivot_time: string;
  confirmed_at: string;
};
export type ReferenceLevel = {
  level_id: string;
  level_type: string;
  label: string;
  price: number;
  source_timeframe: "1h";
  source_range_start: string;
  source_range_end: string;
  source_range_label: string;
  source_complete: boolean;
  known_at: string;
};
export type FibonacciLevel = { ratio: number; label: string; price: number };
export type KeyLevelsResponse = {
  symbol: string;
  source_timeframe: "1h";
  as_of: string;
  dataset_version: string;
  utc_day: string;
  daily_pivot_status: "complete" | "partial" | "no_pivots";
  daily_pivots: DailyPivotPoint[];
  reference_levels: ReferenceLevel[];
  fibonacci: {
    status: "available" | "unavailable";
    direction: "up" | "down" | null;
    source_range_label: string | null;
    first_anchor: {
      pivot_type: "high" | "low";
      price: number;
      pivot_time: string;
      confirmed_at: string;
    } | null;
    second_anchor: {
      pivot_type: "high" | "low";
      price: number;
      pivot_time: string;
      confirmed_at: string;
    } | null;
    levels: FibonacciLevel[];
    includes_optional_levels: boolean;
  };
  disclaimer: string;
};
export type VolumeProfileBin = {
  index: number;
  price_low: number;
  price_high: number;
  allocated_volume: number;
  volume_share: number;
};
export type VolumeProfileLevel = {
  label: string;
  price: number;
  bin_low: number;
  bin_high: number;
  allocated_volume: number;
  volume_share: number;
};
export type VolumeProfileResponse = {
  symbol: string;
  timeframe: "4h" | "1d";
  as_of: string;
  dataset_version: string;
  requested_range_start: string;
  source_range_start: string;
  source_range_end: string;
  source_range_label: string;
  source_candle_count: number;
  expected_candle_count: number;
  missing_candle_count: number;
  source_complete: boolean;
  source_volume: number;
  allocated_volume: number;
  volume_conservation_error: number;
  value_area_fraction: number;
  bin_count: number;
  price_low: number;
  price_high: number;
  poc: VolumeProfileLevel;
  vah: VolumeProfileLevel;
  val: VolumeProfileLevel;
  high_volume_nodes: VolumeProfileLevel[];
  low_volume_nodes: VolumeProfileLevel[];
  bins: VolumeProfileBin[];
  disclaimer: string;
};
export type DailyStatisticsResponse = {
  symbol: string;
  source_timeframe: "1h";
  timezone: "UTC";
  as_of: string;
  dataset_version: string;
  data_start: string | null;
  data_end: string | null;
  sample_count: number;
  status: "ok" | "insufficient_evidence";
  bullish_close: RateStatistic;
  bearish_or_flat_close: RateStatistic;
  flat_days: number;
  weekday: PeriodStatistic[];
  month: PeriodStatistic[];
  time_of_high_utc: HourStatistic[];
  time_of_low_utc: HourStatistic[];
  open_range_distance: {
    n: number;
    high_atr_median: number | null;
    high_atr_p25: number | null;
    high_atr_p75: number | null;
    low_atr_median: number | null;
    low_atr_p25: number | null;
    low_atr_p75: number | null;
    status: "ok" | "insufficient_evidence";
  };
  target_time: {
    target_atr: number;
    upper: {
      hit_rate: RateStatistic;
      median_hours_to_target: number | null;
      hit_time_sample_count: number;
    };
    lower: {
      hit_rate: RateStatistic;
      median_hours_to_target: number | null;
      hit_time_sample_count: number;
    };
  };
  sessions: SessionStatistic[];
  eligible_days_before_volatility_filter: number;
  excluded_partial_days: number;
  excluded_incomplete_days: number;
  excluded_atr_warmup_days: number;
  min_volatility_pct: number | null;
  max_volatility_pct: number | null;
  volatility_definition: string;
  multiple_comparison_warning: string;
  disclaimer: string;
};
export type DailyBiasResponse = {
  symbol: string;
  source_timeframe: "1h";
  timezone: "UTC";
  as_of: string;
  dataset_version: string;
  status: "model_pending" | "insufficient_history";
  train_start: string | null;
  train_end: string | null;
  validation_start: string | null;
  validation_end: string | null;
  train_sample_count: number;
  validation_sample_count: number;
  calibration_start: string | null;
  calibration_end: string | null;
  calibration_sample_count: number;
  evaluation_start: string | null;
  evaluation_end: string | null;
  evaluation_sample_count: number;
  baselines: Array<{
    name: "training_base_rate" | "previous_day_persistence";
    training_bullish_rate: number | null;
    validation_accuracy: RateStatistic;
    validation_accuracy_bootstrap_95: { low: number | null; high: number | null };
  }>;
  prediction_probability_bullish: null;
  model_status: "not_trained" | "artifact_unavailable";
  label_definition: string;
  feature_definition: string;
  disclaimer: string;
};
export type BiasCheckResponse = {
  symbol: string;
  source_timeframe: "1h";
  direction: "long" | "short";
  entered_at: string;
  entry_price: number;
  atr_at_entry: number | null;
  target_atr: number;
  invalidation_atr: number;
  horizon_bars: number;
  target_price: number | null;
  invalidation_price: number | null;
  status:
    | "target_hit"
    | "invalidation_hit"
    | "ambiguous_same_bar"
    | "unresolved"
    | "in_progress"
    | "data_gap"
    | "insufficient_history";
  resolved_at: string | null;
  bars_observed: number;
  favorable_excursion_atr: number | null;
  adverse_excursion_atr: number | null;
  comparison: {
    session: string;
    n: number;
    target_hits: number;
    invalidations: number;
    ambiguous: number;
    unresolved: number;
    data_gaps: number;
    target_rate: RateStatistic;
    target_rate_bootstrap_95: { low: number | null; high: number | null };
    median_bars_to_resolution: number | null;
    median_adverse_excursion_atr: number | null;
    definition: string;
  };
  dataset_version: string;
  as_of: string;
  note: string;
  disclaimer: string;
};
export type EvidenceResponse = {
  schema_version: string;
  symbol: string;
  timeframe: Timeframe;
  as_of: string;
  generated_at: string;
  source: string;
  dataset_version: string;
  latest_candle: Candle;
  indicators: Record<string, number | null>;
  structure: Record<string, string | boolean | object | null>;
  levels: Record<string, number | null>;
  imbalance: Record<string, object>;
  liquidity: Record<string, number | boolean | null>;
  zones: Zone[];
  analogs: AnalogsResponse["summary"];
  data_quality: { is_warmup: boolean; gap_in_lookback: boolean };
  models: Record<string, unknown> | null;
  disclaimer: string;
};
export type ExplanationResponse = {
  schema_version: string;
  symbol: string | null;
  timeframe: string | null;
  as_of: string | null;
  sections: Array<{ title: string; text: string }>;
  glossary: Record<string, string>;
  used_fallback: boolean;
  disclaimer: string;
};
export type ModelPrediction = {
  symbol: string;
  timeframe: string;
  as_of: string;
  label_horizon_candles: number;
  model_family: string;
  model_version: string;
  dataset_version: string;
  probability_up: number;
  calibration_note: string;
  feature_driver_evidence: Array<{ feature: string; impact: number; scale: string }>;
  disclaimer: string;
};
export type ModelValidation = {
  schema_version: string;
  symbol: string;
  timeframe: string;
  label_horizon_candles: number;
  dataset_version: string;
  train_rows: number;
  validation_rows: number;
  train_start: string;
  train_end: string;
  validation_start: string;
  validation_end: string;
  models: Record<string, {
    metrics: Record<string, unknown>;
    bootstrap_95_percent_intervals: Record<string, { low: number | null; high: number | null }>;
    seed_metrics_mean_std?: Record<string, { mean: number; std: number }> | null;
  }>;
};
export type AccountDataCategory =
  | "preferences" | "drawings" | "layouts" | "watchlists" | "notes" | "reading_history" | "indicator_sets";
export type AccountDataItem<T = Record<string, unknown>> = { item_id: string; data: T };
export type AccountDataList = { category: AccountDataCategory; items: AccountDataItem[] };
export type AccountDataWrite<T = Record<string, unknown>> = { data: T };
export type AccountExport = {
  username: string;
  role: UserRole;
  preferences: Record<string, unknown>;
  data: Record<
    Exclude<AccountDataCategory, "preferences">,
    Array<{ id: string; data: Record<string, unknown> }>
  >;
};
export type IndicatorDefinition = {
  id: string;
  name: string;
  description: string;
  parameters: Array<{
    id: string; type: "integer" | "number" | "boolean" | "enum";
    default: number | string | boolean; min?: number; max?: number; options?: string[];
  }>;
  outputs: Array<{
    id: string; name: string; render: "line" | "histogram" | "area" | "points";
    placement: "overlay" | "pane"; unit: "price" | "value" | "volume" | "percent";
  }>;
};
export type IndicatorRegistryResponse = { schema_version: string; indicators: IndicatorDefinition[] };
export type IndicatorSelection = {
  id: string; instance_id: string; params: Record<string, number | string | boolean>;
};
export type IndicatorSeriesRequest = {
  symbol: string; timeframe: Timeframe; limit?: number; end?: string;
  indicators: IndicatorSelection[];
};
export type IndicatorSeriesResponse = {
  symbol: string; timeframe: Timeframe; as_of: string; dataset_version: string;
  series: Array<{
    indicator_id: string; instance_id: string;
    outputs: Array<{
      output_id: string;
      points: Array<{ timestamp: string; value: number | null }>;
    }>;
  }>;
};
export type IndicatorExplanationRequest = {
  symbol: string; timeframe: Timeframe; as_of?: string; indicators: IndicatorSelection[];
};
export type IndicatorExplanationResponse = {
  symbol: string; timeframe: Timeframe; as_of: string;
  sections: Array<{ indicator_id: string; text: string }>; disclaimer: string;
};
export type ApiError = {
  detail:
    | string
    | Array<{ type: string; loc: Array<string | number>; msg: string }>;
};
```

## Error behavior

- Backend validation errors: HTTP 422 with `detail`.
- Unsupported pair/timeframe or missing local data may return 404; distinguish these in the UI.
- Missing model artifacts may return 503; artifact/data conflicts may return 409.
- Auth errors include 401/403/409/429/503 depending on endpoint.
- Preserve `detail` in user-visible errors; do not show stack traces or tokens.
- Do not silently fall back to mock responses after a real API failure.

## Mock-data plan

1. Add deterministic, typed fixture data under `frontend/src/mocks/fixtures/`; use synthetic candles/indicators, the demo timestamp above, and clearly fictional usernames.
2. Use an explicit development-only switch such as `VITE_USE_MOCKS=true`. Show a persistent **MOCK DATA** badge and include the selected scenario in the UI.
3. Provide scenarios for dashboard success, empty/missing 5m history, API error, expired session, no account, authenticated user, admin, model artifacts missing, and model validation success.
4. Mock only existing and proposed contracts. Future indicator registry/series fixtures must use the exact proposed types above.
5. Mock auth must never claim a server account was created; it may simulate navigation only and must be visibly labelled.
6. Disable mocks in production builds. Never automatically switch to mocks because the backend returned an error.
7. Browser tests should run once against fixtures and once against the live local API where artifacts/data are present.

### Synthetic research-panel fixture examples

These examples describe internal development fixtures only. Keep the persistent
**MOCK DATA** badge outside the API payload. `synthetic-demo-v1` and the dates
below are fictional; never use these values as backend history. TradingView is
an external widget and does not use DATANEXIS fixtures.

```ts
const educationalDisclaimer =
  "For educational use only. This dashboard presents historical calculations and is not financial advice.";
const insufficientRate: RateStatistic = {
  n: 12,
  events: 7,
  rate: null,
  ci_low: null,
  ci_high: null,
  status: "insufficient_evidence",
};

export const dailyStatisticsLowN: DailyStatisticsResponse = {
  symbol: "BTC/USDT",
  source_timeframe: "1h",
  timezone: "UTC",
  as_of: "2000-01-13T00:00:00Z",
  dataset_version: "synthetic-demo-v1",
  data_start: "2000-01-01",
  data_end: "2000-01-12",
  sample_count: 12,
  status: "insufficient_evidence",
  bullish_close: insufficientRate,
  bearish_or_flat_close: { ...insufficientRate, events: 5 },
  flat_days: 0,
  weekday: [],
  month: [],
  time_of_high_utc: [],
  time_of_low_utc: [],
  open_range_distance: {
    n: 12,
    high_atr_median: null,
    high_atr_p25: null,
    high_atr_p75: null,
    low_atr_median: null,
    low_atr_p25: null,
    low_atr_p75: null,
    status: "insufficient_evidence",
  },
  target_time: {
    target_atr: 1,
    upper: { hit_rate: insufficientRate, median_hours_to_target: null, hit_time_sample_count: 0 },
    lower: { hit_rate: insufficientRate, median_hours_to_target: null, hit_time_sample_count: 0 },
  },
  sessions: [],
  eligible_days_before_volatility_filter: 12,
  excluded_partial_days: 0,
  excluded_incomplete_days: 0,
  excluded_atr_warmup_days: 0,
  min_volatility_pct: null,
  max_volatility_pct: null,
  volatility_definition: "Synthetic fixture definition.",
  multiple_comparison_warning: "Synthetic fixture warning.",
  disclaimer: educationalDisclaimer,
};

export const dailyBiasUnavailable: DailyBiasResponse = {
  symbol: "BTC/USDT",
  source_timeframe: "1h",
  timezone: "UTC",
  as_of: "2000-01-13T00:00:00Z",
  dataset_version: "synthetic-demo-v1",
  status: "insufficient_history",
  train_start: null,
  train_end: null,
  validation_start: null,
  validation_end: null,
  train_sample_count: 0,
  validation_sample_count: 0,
  calibration_start: null,
  calibration_end: null,
  calibration_sample_count: 0,
  evaluation_start: null,
  evaluation_end: null,
  evaluation_sample_count: 0,
  baselines: [],
  prediction_probability_bullish: null,
  model_status: "not_trained",
  label_definition: "Synthetic fixture definition.",
  feature_definition: "Synthetic fixture definition.",
  disclaimer: educationalDisclaimer,
};

export const fractalsInsufficient: FractalsResponse = {
  schema_version: "1.0",
  dataset_version: "synthetic-demo-v1",
  symbol: "BTC/USDT",
  timeframe: "1h",
  as_of: "2000-01-13T00:00:00Z",
  method: "z_normalized_close_window_euclidean",
  window_candles: 48,
  horizon_candles: 24,
  status: "insufficient_evidence",
  summary: {
    n: 0,
    up_share: null,
    ci_low: null,
    ci_high: null,
    median_forward_return: null,
    status: "insufficient_evidence",
    nearest_analog_timestamps: [],
  },
  analogs: [],
  outcome_groups: [
    { outcome: "up", n: 0, status: "insufficient_evidence", path: [] },
    { outcome: "down", n: 0, status: "insufficient_evidence", path: [] },
  ],
  label: "Historical analog paths describe prior observations; they are not forecasts.",
  disclaimer: educationalDisclaimer,
  unavailable_reason: "Synthetic fixture represents no qualifying history.",
};
```
