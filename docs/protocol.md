# Datanexis Protocol

**Version:** 1.2 (v0.50 profile reaction diagnostic)
**Status:** Section 8c records the approved train/validation-only learned-path pilot; Section 12b defines causal volume-profile reaction outcomes. Later changes to these definitions require a new protocol version and Change Log entry.

Principle: Python calculates every number. Text (template or optional local LLM) only explains a validated payload.

---

## 1. Data source and schema

- **Source:** Binance spot market via CCXT. One exchange for the whole dataset (stored in the `source` column).
- **Symbols:** BTC/USDT, ETH/USDT.
- **Timeframes:** 5m, 15m, 1h, 4h, 1d. All timestamps are UTC and mark the candle **open** time.
- **History:** 5m starts 2023-01-01; other timeframes start 2021-01-01. Each ends at the last closed candle at dataset build time.
- **Schema:** `timestamp, open, high, low, close, volume, symbol, timeframe, source`.
- **Closed candles only:** a candle is used only after its close time (`timestamp + timeframe`) has passed. The still-forming candle is never stored or used.
- **Dataset version:** recorded in `data/cleaned/manifest.json` (row counts and SHA-256 hashes). Every result in the report names the dataset version it used.
- **Raw data is never edited.** Cleaning writes to a separate partition.

### Known gaps (from the quality report, 2026-11-28)

The historical report predates 5m support. The 5m partition has not yet been
backfilled, so its coverage and gap statistics are not available.

| Timeframe | Gaps per symbol | Missing candles | Largest gap |
| --- | --- | --- | --- |
| 15m | 7 | 70 | 18 candles (4.5 h) |
| 1h | 7 | 14 | 4 candles (4 h) |
| 4h, 1d | 0 | 0 | none |

- Gaps are **flagged, never filled** (no invented candles).
- Any feature row whose lookback window contains a gap gets `gap_in_lookback = True` and is **excluded from ML training and analog search**. It may still be displayed.
- `[DECISION]` **Primary timeframe for ML and analogs: 1h**. Models remain trained on 1h only; 5m, 15m, 4h and 1d are available for feature analysis and display.

### Warm-up

- The first 200 candles of each series are excluded from analysis so indicators have stabilised.

---

## 2. Indicator definitions

All indicators at time `t` use only candles closed at or before `t`.

| Indicator | Definition |
| --- | --- |
| EMA(20), EMA(50) | Exponential moving average of close, `span = n`, `adjust = False`. |
| RSI(14) | Wilder's RSI: average gain and average loss smoothed with `alpha = 1/14`; `RSI = 100 - 100 / (1 + RS)`. |
| True range | `max(high - low, abs(high - prev_close), abs(low - prev_close))`. |
| ATR(14) | Wilder smoothing of true range, `alpha = 1/14`. |
| Bollinger(20, 2) | Middle = SMA(20) of close. Upper/lower = middle ± 2 × rolling standard deviation with `ddof = 0` (population, as in TA-Lib). Also stored: `%B = (close - lower) / (upper - lower)` and `bandwidth = (upper - lower) / middle`. |
| MACD(12, 26, 9) | MACD line = EMA(12, close) - EMA(26, close); signal = EMA(9, MACD line); histogram = MACD line - signal. All EMAs use `adjust = False`; the signal EMA starts at the first valid MACD line. `fast` must be smaller than `slow`. |

Selectable indicator series use the formulas above with validated parameters from
`GET /indicators`. They return `null` until their required lookback is
available: EMA and ATR for the first `period - 1` candles; RSI for the first
`period` candles; Bollinger bands for the first `period - 1` candles; MACD line
until `slow - 1`, and signal/histogram until `slow + signal - 2`; volume has no
warm-up. Points retain the UTC candle-open timestamp and use closed candles only.

### Candle geometry

- `body = abs(close - open)`
- `upper_wick = high - max(open, close)`
- `lower_wick = min(open, close) - low`
- `range = high - low`
- `body_ratio = body / range` (0 when `range = 0`)
- `direction = +1` if `close > open`, `-1` if `close < open`, `0` otherwise

### Verification

Each indicator is checked in a test against a trusted library (tolerance 1e-6 after warm-up).

---

## 3. Swing pivot rule

- Window `k = 5` (`pivot_window` in `settings.yaml`).
- **Pivot high at candle `i`:** `high[i] > max(high[i-k .. i-1])` AND `high[i] >= max(high[i+1 .. i+k])`. (Ties on the right side keep the first of equal highs.)
- **Pivot low at candle `i`:** mirrored: `low[i] < min(low[i-k .. i-1])` AND `low[i] <= min(low[i+1 .. i+k])`.
- **Confirmation:** a pivot is only known when candle `i + k` has closed. Every pivot stores `pivot_time` (candle `i`) and `confirmed_time` (close of candle `i + k`).
- At time `t`, only pivots with `confirmed_time <= t` may be used. This applies to market structure, zones and analogs.

---

## 4. Market structure rules

Using confirmed pivots only:

- Compare each confirmed pivot high with the previous confirmed pivot high: **HH** (higher) or **LH** (lower). Same for pivot lows: **HL** or **LL**.
- **Trend state:**
  - `uptrend` if the latest high is HH and the latest low is HL
  - `downtrend` if the latest high is LH and the latest low is LL
  - `range` otherwise
- **Break of structure (BOS):**
  - Bullish BOS: a candle **closes** above the most recent confirmed pivot high.
  - Bearish BOS: a candle **closes** below the most recent confirmed pivot low.
  - Wicks alone do not count.

---

## 5. Previous-week levels

- Week = Monday 00:00 UTC to Sunday 23:59 UTC.
- Stored: previous week high (PWH), low (PWL) and close (PWC).
- Available only from Monday 00:00 UTC of the following week.
- Distance of current close to each level is also stored in ATR units: `(close - level) / ATR(14)`.

---

## 6. Imbalance and liquidity rules

- **Fair value gap (FVG), 3 candles `i-2, i-1, i`:**
  - Bullish: `low[i] > high[i-2]`, zone = `[high[i-2], low[i]]`
  - Bearish: `high[i] < low[i-2]`, zone = `[high[i], low[i-2]]`
  - Known at the close of candle `i`.
  - `[DECISION]` Minimum size = 0.25 × ATR(14), smaller gaps are ignored.
  - Status: `open`, `partially filled` (price re-enters the zone), `filled` (price trades through the far edge).
- **Equal highs / equal lows (liquidity pools):** two or more confirmed pivots of the same type within `0.10 × ATR(14)` of each other. `[DECISION]` tolerance to be tuned on synthetic tests only, not on model results.

---

## 7. Support and resistance zones

- Input: confirmed pivot highs and lows known at time `t`.
- Cluster pivots whose prices are within `zone_atr_multiplier × ATR(14)` (default 0.5) of each other, using ATR at the time of the latest pivot in the cluster.
- **Zone bounds:** `lower = min(pivot prices in cluster)`, `upper = max(pivot prices in cluster)`, then widened by `0.10 × ATR(14)` on each side.
- Each zone stores: `lower`, `upper`, `touch_count`, `first_pivot_time`, `last_touch_time`.
- `[DECISION]` Minimum 2 touches for a zone to be displayed.
- Zone is **support** if it lies below the current close, **resistance** if above, and **contested** if the close is inside it.
- `[DECISION]` A zone expires if untouched for 1000 primary-timeframe candles (1000 hours). Feature generation converts this elapsed duration to the equivalent number of candles for the selected timeframe.
- Display always shows zones as ranges, never as a single exact price.

---

## 8. Historical analog retrieval

- **Feature vector** `[DECISION]` (starting set, kept small): RSI(14), (close - EMA20)/ATR, (close - EMA50)/ATR, ATR/close, Bollinger %B, bandwidth, trend state (encoded), distance to nearest support and resistance zone in ATR units.
- **Scaling:** standardise using **training-period** mean and standard deviation only.
- **Search:** k-nearest neighbours, Euclidean distance, `k = 50` `[DECISION]`.
- **Allowed candidates:** only candles whose outcome window is fully known at time `t`, i.e. index `<= t - H` (H = label horizon, Section 9), and not within the most recent `analog_recent_exclusion_candles`.
- **Spacing:** request up to `analog_candidate_multiplier × k` nearest candidates, then greedily keep nearest-to-farthest candidates at least `analog_min_spacing_candles` apart. Return fewer than `k` if spacing leaves fewer candidates; `n` is the number kept.
- **Output per analog:** timestamp, distance, forward return over horizon H.
- **Uncertainty:** show sample count `n`, share of up outcomes, and a 95% Wilson confidence interval. If `n < 30` after exclusions, show "insufficient evidence" instead of a percentage.

## 8b. Fractal Finder historical path estimates

- **Scope:** the initial v0.50 Fractal Finder is a deterministic historical
  analog baseline. It is separate from the Section 8 indicator-vector analogs
  and the Section 9 four-candle direction label.
- **Window and horizon:** use the recommended 48 closed 1h closes ending at the
  query candle and a 24-candle forward path. These are the current
  implementation defaults; confirm or revise Question 4 in `V050_PLAN.md`
  before any learned-model evaluation.
- **Shape distance:** z-normalize each 48-close window independently using the
  population standard deviation, then rank by root-mean-square Euclidean
  distance. A flat window maps to zeros.
- **Candidate eligibility:** require a complete, gap-free lookback and future
  path. The candidate's full future path must end strictly before the query
  window begins, so a historical example cannot overlap the query. Keep selected
  examples at least `window + horizon` candles apart; return fewer than 50 when
  this spacing or missing data requires it.
- **Path scaling:** for each candidate and step `j` from 0 through 24, store
  `(candidate_close[j] - candidate_start_close) / candidate_start_ATR`. The
  backend maps each selected path to the query close and query ATR for chart
  coordinates. Report per-outcome q25, median and q75 paths, plus each selected
  analog's path and distance.
- **Outcome groups:** label a path `up` when its endpoint close is greater than
  its start close; otherwise label it `down` (including ties). Group summaries
  carry their own `n` and `status`. A group below 30 examples is marked
  `insufficient_evidence`; any values shown remain descriptive sample
  summaries.
- **Disclosure:** every path display says historical analog estimates describe
  prior observations and are not forecasts. These paths are not trade signals.
- **Not yet validated:** no DTW sensitivity comparison or learned path model is
  included in this baseline endpoint. Any validation-based method selection or
  model training needs a separately approved, train/validation-only job and a
  purged horizon.

## 8c. Approved learned-path pilot

- **Purpose:** one bounded research comparison for the Fractal Finder. This is
  not production integration, model selection for the locked test, or a claim
  that learned paths are forecasts.
- **Sampling:** use the existing 1h features. Select one query per UTC day at
  the 11:00 candle open, after the prior 48 closed hourly candles are available.
  Require a complete, gap-free 48-row input and a complete, gap-free 24-bar
  forward path; exclude warm-up and invalid ATR rows.
- **Target:** the 24 values at steps 1 through 24 are
  `(close[t+j] - close[t]) / ATR14[t]`. Step 0 is implicitly zero. The existing
  nine ordered sequence features in `ml/sequences.py` are the CNN input.
- **Chronological splits:** train through 2024-06-30; validation is
  2024-07-01 through 2025-06-30. Each target path must finish inside its own
  split. The first chronological half of valid validation queries is used only
  for early stopping; purge any early-validation target whose horizon reaches
  the first held-out evaluation query. Report final metrics only on the later
  half. Never open or use the locked test period.
- **Scaler and model:** fit a per-feature standard scaler on training windows
  only. Train one seed (42) per symbol with a compact two-layer 1D CNN that
  returns q25, median and q75 for each of 24 path steps. Use Adam at 0.001,
  batch size 128, no more than 40 epochs, early stopping on early-validation
  pinball loss with patience 5. This one-seed result is a pilot only; any
  production or release model needs separate review and a multi-seed protocol.
- **Retrieval baselines:** Euclidean retrieval uses the Section 8b independent
  z-normalization, RMS distance, `k = 50`, and 72-bar spacing. DTW is a
  sensitivity baseline only: rerank the 200 closest Euclidean candidates with
  Sakoe-Chiba band radius 5, then apply the same `k` and spacing. Both baselines
  use only candidates whose full 24-bar path ends before the query lookback
  starts.
- **Metrics:** primary score is per-query mean absolute error across the 24
  ATR-normalized steps. Report the paired moving-block bootstrap 95% interval
  for CNN minus each baseline (2,000 replicates; block length 7 daily queries),
  sample N, the central 50% interval point coverage and mean width, candidate
  counts, and all symbols separately. Do not tune against the final evaluation
  block.
- **Retention:** retain a candidate checkpoint for further review only when
  the CNN beats Euclidean retrieval with a paired 95% interval upper bound below
  zero and central 50% path coverage between 0.40 and 0.60. Otherwise retain
  metrics only and keep the deterministic baseline. Passing this pilot does not
  authorize model integration.
- **Compute and data boundary:** run in the owner's Google Colab account with
  seed 42, a hard cap of 15 compute units and a 2-hour training time cap, with
  2 units reserved for setup, transfer and shutdown. Refuse the run if the
  displayed runtime rate cannot fit that budget. Upload only engineered
  sequence features, z-normalized close shapes, ATR-normalized paths and split
  metadata; never upload raw OHLCV, credentials or locked-test data. Do not
  train on the laptop.

---

## 9. ML label definition (predeclared)

- **Horizon `H` = 4 candles** on the primary timeframe (1h), i.e. 4 hours ahead. `[DECISION]`
- **Label:** `y = 1` if `close[t + H] > close[t]`, else `y = 0` (binary direction).
- Rows without a complete future window are dropped.
- Features at time `t` use only candles closed at or before `t`.
- **Metrics:** balanced accuracy (primary), ROC-AUC, log loss, Brier score, F1. Always reported next to the base-rate and persistence baselines.
- Models compared: base-rate, persistence, logistic regression, analog k-NN, LightGBM or XGBoost, and the deep learning models in Section 9b (GRU and LSTM; small Transformer as a stretch goal). One tree model is chosen for TreeSHAP before the test period is touched.
- A result where ML does not beat the baselines is reported as a valid result.

---

## 9b. Deep learning models

- **Models:** GRU and LSTM (core). Small Transformer encoder (stretch, only after GRU and LSTM are finished).
- **Input:** the last `W = 48` closed 1h candles ending at time `t`. `[DECISION]` Window sizes {24, 48, 96} are tried during tuning.
- **Features per step** `[DECISION]`: log return, (high - low) / close, body ratio, RSI(14), (close - EMA20) / ATR, (close - EMA50) / ATR, ATR / close, Bollinger %B, change in log volume.
- **Gaps:** any window that contains a data gap is dropped.
- **Label, splits and purge gap:** identical to Sections 9 and 10, so all models are compared fairly.
- **Scaling:** fitted on the training period only.
- **Training:** Adam optimiser, learning rate 1e-3, batch size 128, maximum 50 epochs, early stopping with patience 5 on validation log loss, gradient clipping at 1.0. Class-weighted loss only if the classes are more imbalanced than 55/45.
- **Tuning (validation set only):** the search space is fixed before running: window {24, 48, 96}, hidden size {32, 64}, layers {1, 2}, dropout {0.1, 0.3}, learning rate {1e-3, 3e-4}. Maximum 12 trials per model. Every trial is logged in `ml/results/tuning_log.csv`.
- **Seeds:** each final deep model is trained with 5 seeds; results are reported as mean and standard deviation.
- **Hardware:** laptop CPU or free Colab GPU. Hardware choice must not change the protocol.
- **Explanations:** TreeSHAP for the tree model. Permutation importance (and integrated gradients if time allows) for the deep models.
- **Calibration:** reliability curves and Brier score for every model. Any calibrator is fitted on validation data only.
- **Ablation:** models are retrained with feature groups (indicators only; + candle geometry; + market structure and zones; everything) to show which groups help.
- **Uncertainty:** results include bootstrap 95% confidence intervals on the test set so small differences are not over-claimed.

---

## 9c. ML feature set

The tabular ML dataset uses only the following scale-free numeric features. All
values at time `t` use the current and earlier closed candles only. The dataset
may retain timestamp and source metadata, but those are not model features.

| Group | Feature columns and definition |
| --- | --- |
| Indicators and candle geometry | `rsi_14`, `bollinger_percent_b`, `bollinger_bandwidth`, `ema20_dist_atr = (close - ema_20) / atr_14`, `ema50_dist_atr = (close - ema_50) / atr_14`, `ema_spread_atr = (ema_20 - ema_50) / atr_14`, `atr_pct = atr_14 / close`, `range_atr = range / atr_14`, `body_ratio`, `upper_wick_ratio = upper_wick / range`, `lower_wick_ratio = lower_wick / range`, and `direction`. Wick ratios are zero when range is zero. |
| Past returns and volume | `log_return_1`, `log_return_4`, and `log_return_24` are log(close / prior close at that lag). `volume_ratio_24` divides current volume by the rolling mean of up to the last 24 volumes, including the current closed candle. |
| Structure | `trend_state_code` encodes uptrend/range/downtrend as +1/0/-1; `high_structure_code` encodes HH/LH as +1/-1 and other states as 0; `low_structure_code` encodes HL/LL as +1/-1 and other states as 0; `bullish_bos` and `bearish_bos` are 0/1. |
| Weekly levels | `close_to_previous_week_high_atr`, `close_to_previous_week_low_atr`, and `close_to_previous_week_close_atr`, as defined in Section 5. |
| Zones | `nearest_support_distance_atr`, `nearest_resistance_distance_atr`, `has_support_zone`, `has_resistance_zone`, `support_zone_count`, `resistance_zone_count`, and `in_contested_zone`. Distances are capped at `zone_distance_cap_atr`; a missing support or resistance zone receives the cap value and its corresponding `has_*_zone` flag is 0. |
| Imbalance and liquidity | `has_open_bullish_fvg` and `has_open_bearish_fvg` are 1 for open or partially filled gaps; `equal_highs` and `equal_lows` are 0/1. |

Raw prices, raw EMA/Bollinger levels, timestamps, strings, and zone pivot/touch
timestamps are not ML features. The exact ordered feature columns are defined
in `ml/features.py`; numeric parameters are read from `config/settings.yaml`.

---

## 10. Splits and evaluation

`[DECISION]` Dates (to be confirmed with supervisor):

| Set | Period (UTC) |
| --- | --- |
| Train | 2021-01-01 to 2024-06-30 |
| Validation | 2024-07-01 to 2025-06-30 |
| Test (locked) | 2025-07-01 to 2026-11-28 |

- All splits are chronological. **No random splits, no shuffling across time.**
- **Purge / embargo:** drop `H` candles at each boundary so overlapping label windows do not leak across sets.
- **Walk-forward:** expanding-window folds inside train + validation, with the same purge gap.
- **Test set is frozen:** each final model is evaluated on it once, after all tuning is finished. No retuning afterwards.
- Hyperparameter search is small and every run is logged.

---

## 11. Leakage controls

- Automated test: features computed on the full series must equal features computed on data truncated at `t`, for every feature and a sample of timestamps.
- Scalers, zones, analog statistics and thresholds are fitted on training data only.
- Replay mode shows only information available at the chosen timestamp.

---

## 12. Reproducibility

- Random seed 42 (`random_seed` in `settings.yaml`).
- Every report states: dataset version, code commit hash, settings file used.
- Every dashboard reading is written to the audit log (timestamp, data version, parameters, payload, narration).

## 12a. Historical daily statistics

- Source: closed 1h candles grouped by UTC calendar day. A day is included only
  when all 24 hourly candles are present with the expected UTC timestamps.
  Partial current days and days with missing or duplicate hourly intervals are
  excluded; candles are never filled or interpolated.
- Statistics are capped at `val_end` (train plus validation). The API must not
  open or read any monthly partition after the validation end, even if a caller
  requests a later `as_of` time. The response states its effective `as_of`,
  dataset version, and included date range.
- Daily direction is bullish when the UTC daily close is above the open;
  otherwise it is bearish-or-flat. Flat days are also counted separately.
- Time of daily high/low is the UTC hour of the first hourly candle containing
  that extreme. Ties resolve to the earliest hourly candle.
- Open-to-high and open-to-low distances are divided by the average true range
  of the prior 14 consecutive complete UTC days. True range includes the prior
  daily close gap. The measured day is never part of its own ATR.
- The default target is `1.0` times that prior ATR from the daily open. The API
  accepts a target multiplier greater than zero and at most 5. A hit is first
  reported at the close of the first 1h candle whose high/low crosses the level;
  time is reported in whole hours after UTC midnight. If both sides are crossed
  in one candle, both are recorded and no intrabar ordering is inferred.
- Volatility is the same prior 14-day average true range divided by the prior
  close, expressed as a percentage. Optional minimum/maximum filters apply to
  that value before daily summaries are computed.
- UTC sessions are Asia 00:00–08:00, London 08:00–13:00, New York 13:00–21:00,
  and remainder 21:00–24:00. A daily high/low is assigned to the session of its
  first hourly candle.
- Every reported event rate includes its sample size and 95% Wilson interval
  when `N >= 30`. For smaller samples, the rate and interval are withheld and
  the status is `insufficient_evidence`; counts remain visible. Breakdowns are
  descriptive, and multiple-comparison warnings are shown.

## 12b. Key levels and volume profile

- Daily P1/P2 use 1h pivots only after their confirmation candle has closed.
  P1 is the first pivot confirmed during the UTC day; P2 is the next confirmed
  pivot of the opposite type. When confirmation times tie, sort by pivot time,
  then high before low. A pivot may have formed before the day opened if its
  confirmation occurs during that day. The displayed zone is the full
  high-low range of the source pivot candle, with that candle and confirmation
  time included in the payload.
- Confirmed swing and Fibonacci calculations reset at a missing 1h interval.
  Fibonacci uses the latest confirmed pivot and its nearest earlier confirmed
  pivot of the opposite type in the same uninterrupted segment. Retracement
  ratios shown by default are 0.500, 0.618, and 0.750. Optional ratios are
  0.236, 0.382, and 0.786. Levels are labelled with both confirmed source
  pivots and their times.
- Previous UTC week/month high, low, and close use the last completed period.
  Each level reports its source range and whether every expected 1h candle was
  present; incomplete ranges are explicitly marked.
- Volume profiles use closed 4h or 1d candles. The default range is the prior
  30 days ending at effective `as_of`, configurable from 7 to 365 days; the
  default is 48 equal-price bins, configurable from 12 to 200. Candle volume is
  distributed uniformly across its high-low range in proportion to price-bin
  overlap. A zero-range candle assigns all its volume to the bin containing its
  close. This is an OHLCV approximation, not exchange trade-level volume.
- POC is the bin with the greatest allocated volume; ties use the lower-price
  bin. The 70% default value area starts at POC and expands toward the adjacent
  bin with more volume until its target is reached; ties expand lower first.
  VAH is the upper edge of the final included bin and VAL is the lower edge.
  High/low volume nodes are local bin maxima/minima, ranked by allocated volume;
  at most three of each are returned. The response includes bins and a volume
  conservation check. Missing candles are never filled and source coverage is
  reported.
- Historical profile reaction scores compare only the POC, VAH, and VAL from
  rolling 4h or 1d profiles built at 00:00 UTC every 2 days from the preceding
  `lookback_days` of closed source candles, starting at the first UTC midnight
  with a complete source window. A profile snapshot is eligible only when its
  full source window is present. The next 24 closed 1h candles are
  searched for the first bar whose range touches a level after the prior close
  approached from one side. The approach side is fixed from that prior close;
  a prior close exactly at the level does not establish a side or count as a
  touch.
  The touch bar is excluded from outcome resolution because its intrabar event
  order is unknown. ATR at touch is Wilder ATR over the prior 14 closed 1h
  candles, known before the touch bar; events without positive ATR are
  unresolved. The following 24 closed 1h candles resolve the event: a move of
  0.5 ATR away from the level is positive, while a close through the level by
  0.25 ATR toward the opposite side is negative. If both conditions occur in
  one candle, the event is unresolved; if neither occurs by the end of the
  horizon, it is also unresolved. Missing hours exclude the snapshot. Untouched
  levels are counted separately. The positive rate uses only resolved touches
  as its denominator; Wilson rate and interval are withheld below 30 resolved
  events. Snapshot outcome windows do not overlap, but rolling source windows
  do, so intervals are descriptive rather than independent-sample inference.
  The API reports counts for touches, no-touch snapshots, resolved positives
  and negatives, and unresolved events separately.
- Newly added historical level/profile endpoints use the same train+validation
  cutoff as Section 12a and may not open monthly partitions after `val_end`.

## 12c. Daily bias and Bias Check

- Daily bias uses the complete-day and train/validation boundaries in Section
  12a. The label is bullish when a UTC day's close is above its open and bearish
  otherwise, including an exactly flat close. The horizon is one calendar day.
- Features for day `d` are drawn only from complete daily candles closed before
  `d`: close-based returns ending on the prior day over 1, 3, and 7 days;
  prior 14-consecutive-day average true range divided by the prior close;
  prior-day high-low range divided by the prior close; prior-day direction;
  and UTC weekday/month. No same-day high, low, or close is a feature. Lag
  windows reset after an incomplete or missing UTC day. Rows without a complete
  feature window are excluded.
- The validation baselines report the training bullish rate, a majority
  direction fitted only on training labels, and a persistence direction equal
  to the previous complete day's direction. Validation metrics report correct
  predictions, N, 95% Wilson intervals, and deterministic 1,000-replicate
  seven-observation moving-block bootstrap intervals; accuracy intervals and
  rates are withheld when N < 30. These baselines are descriptive.
- For the daily classifier experiment, fit preprocessing and model weights on
  training rows only. Sort the unique complete dates in validation; the first
  half is the calibration period and the second half is the untouched
  evaluation period. Fit sigmoid/Platt calibration on model scores from the
  calibration period. Report classifier and baseline metrics on the same later
  evaluation dates only. A minimum of 60 validation dates is needed to form
  the two periods; the evaluation sample must still meet the N >= 30 threshold.
- Retain the calibrated daily-bias candidate only when the upper bound of the
  paired 95% seven-observation moving-block bootstrap interval for its Brier
  score difference (candidate minus baseline) is below zero against both the
  training base-rate and training-fitted previous-day persistence probability
  baselines, and its evaluation expected calibration error is no greater than
  0.10. Use 2,000 paired bootstrap resamples for these Brier differences.
  Otherwise, keep the descriptive baselines and omit the classifier artifact.
  Do not tune another model against the same evaluation period.
- The daily classifier remains unavailable until its Colab job is separately
  approved, reviewed, and validated. An unavailable model must not emit a
  probability or bias label.
- Bias Check accepts a user-entered long/short idea at an exact UTC 1h candle
  open and a positive entry price. Its default favorable target and adverse
  invalidation are each 1.0 times ATR at entry; the default resolution horizon
  is 24 hourly bars. ATR is the arithmetic mean of the preceding 14 true ranges
  and is available only when those bars, their prior closes, and the entry
  candle form one consecutive hourly sequence.
- The outcome path begins with the hourly candle timestamped at the entered
  time and proceeds over closed candles. A candle may establish a target hit or
  invalidation hit, but if it crosses both levels the result is
  `ambiguous_same_bar`; no intrabar order is inferred. A full horizon without
  either event is unresolved. A missing hourly timestamp ends inference with a
  data-gap status; a shorter available suffix is in progress. Excursion values
  are maximum favorable/adverse high-low distances from entry, divided by the
  entry ATR, over observed bars.
- The conditional baseline uses only candidate paths whose full horizon ends
  before the requested idea time, in the same UTC session and for the same
  direction, ATR multipliers, and resolution horizon. A historical candidate
  enters at that 1h candle's open price. Target rate uses only unambiguous
  target or invalidation outcomes; ambiguous, unresolved and gap examples are
  counted separately. Target rate includes Wilson and deterministic 1,000-replicate
  percentile bootstrap intervals when N >= 30. This is a historical
  comparison, not a forecast or advice.
- Bias APIs may read training and validation partitions only. They must reject
  idea times in the locked test period, must not persist user ideas, and must
  return an explicit missing-model state instead of inventing predictions.

---

## 13. Limitations and disclaimer

- Educational decision support only. Not financial advice, not a trading signal, no execution, no guarantee of outcomes.
- TreeSHAP explains the model's output, not market causation.
- Historical analogs describe the past, not the future.
- Data comes from one exchange. Prices and volumes differ across venues.
- Known data gaps are listed in Section 1.
- Cryptocurrency markets are volatile and may change regime after the training period.

---

## Change Log

| Date | Version | Change | Reason |
| --- | --- | --- | --- |
| 2026-11-29 | 0.1 | First draft | Created before feature engineering |
| 2026-11-29 | 0.2 | Added Section 9b (GRU, LSTM, optional Transformer, tuning, seeds, calibration, ablation) | Deep learning made a core part of the project, declared before any training |
| 2026-11-29 | 0.3 | Added Section 9c scale-free ML feature set and analog spacing rule | Prevent raw price levels and clustered analog examples from biasing ML inputs/results |
| 2026-12-01 | 0.4 | Added 5m history from 2023-01-01, retained 1h-only model inputs, and defined equivalent zone expiry across timeframes | Extend multi-timeframe data/features without changing the model's primary timeframe |
| 2026-12-07 | 0.5 | Defined complete-day statistics, prior-only volatility/target measures, UTC sessions, sample thresholds, and a train+validation-only data cap | Make v0.50 descriptive statistics reproducible and prevent access to the spent locked holdout |
| 2026-12-07 | 0.6 | Defined daily P1/P2 confirmation, gap-safe Fibonacci anchors, previous period source coverage, and deterministic 4h/1d volume profiles | Make evidence levels reproducible and preserve missing-data/volume approximation labels |
| 2026-12-07 | 0.7 | Defined causal daily bias features/baselines, daily label, ATR-based Bias Check outcomes, ambiguity/gap handling, and same-session comparison | Keep bias inputs causal, outcomes reproducible, and the locked test period out of analysis |
| 2026-12-07 | 0.8 | Defined the Colab daily-bias train/calibration/evaluation split and paired Brier/ECE retention rule | Prevent calibration leakage and require measurable validation improvement before keeping a model |
| 2026-12-08 | 0.9 | Defined the deterministic Fractal Finder window, horizon, non-overlap, ATR path scaling, outcome groups, and disclosure | Keep historical path summaries causal, reproducible, and explicitly descriptive |
| 2026-12-08 | 1.0 | Froze the approved one-seed, train/validation-only learned-path pilot, purged evaluation split, Euclidean/DTW baselines, metrics and 15-unit Colab cap | Make the bounded Fractal Finder comparison reproducible and prevent test leakage or open-ended compute use |
| 2026-12-08 | 1.1 | Added selectable MACD parameters/formula and closed-candle warm-up/null semantics for the indicator-series API | Make the server registry and chart series reproducible and explicit about when each indicator becomes available |
| 2026-12-08 | 1.2 | Defined causal rolling-profile reaction snapshots, side-aware touch outcomes, ATR thresholds, ambiguity/gap handling, sample counts and Wilson display threshold | Make the approved deterministic volume-profile reaction diagnostic reproducible and avoid intrabar-order assumptions |
