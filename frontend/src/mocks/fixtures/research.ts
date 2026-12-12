import type {
  AccountDataItem,
  BiasCheckHistoryRecord,
  BiasCheckResponse,
  DailyBiasResponse,
  DailyStatisticsResponse,
  FractalsResponse,
  KeyLevelsResponse,
  ProfileReactionScore,
  ProfileReactionsResponse,
  RateStatistic,
  Timeframe,
  VolumeProfileBin,
  VolumeProfileResponse,
} from "../../api/types";
import { MOCK_AS_OF_UTC } from "./candles";

const EDUCATIONAL_DISCLAIMER =
  "For educational use only. This dashboard presents historical calculations and is not financial advice.";

const SYNTHETIC_DATASET_VERSION = "synthetic-demo-v1";

const insufficientRate: RateStatistic = {
  n: 12,
  events: 7,
  rate: null,
  ci_low: null,
  ci_high: null,
  status: "insufficient_evidence",
};

/**
 * Contract-specified low-sample synthetic daily statistics fixture.
 * Development mock mode only; never presented as live backend history.
 */
export const dailyStatisticsLowN: DailyStatisticsResponse = {
  symbol: "BTC/USDT",
  source_timeframe: "1h",
  timezone: "UTC",
  as_of: "2000-01-13T00:00:00Z",
  dataset_version: SYNTHETIC_DATASET_VERSION,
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
    upper: {
      hit_rate: insufficientRate,
      median_hours_to_target: null,
      hit_time_sample_count: 0,
    },
    lower: {
      hit_rate: insufficientRate,
      median_hours_to_target: null,
      hit_time_sample_count: 0,
    },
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
  disclaimer: EDUCATIONAL_DISCLAIMER,
};

/**
 * Contract-specified unavailable daily bias fixture.
 */
export const dailyBiasUnavailable: DailyBiasResponse = {
  symbol: "BTC/USDT",
  source_timeframe: "1h",
  timezone: "UTC",
  as_of: "2000-01-13T00:00:00Z",
  dataset_version: SYNTHETIC_DATASET_VERSION,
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
  disclaimer: EDUCATIONAL_DISCLAIMER,
};

/**
 * Contract-specified insufficient Fractal Finder fixture.
 */
export const fractalsInsufficient: FractalsResponse = {
  schema_version: "1.0",
  dataset_version: SYNTHETIC_DATASET_VERSION,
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
  label:
    "Historical analog paths describe prior observations; they are not forecasts.",
  disclaimer: EDUCATIONAL_DISCLAIMER,
  unavailable_reason: "Synthetic fixture represents no qualifying history.",
};

/**
 * Contract-specified low-sample synthetic profile reactions fixture.
 */
export const profileReactionsInsufficient: ProfileReactionsResponse = {
  symbol: "BTC/USDT",
  timeframe: "4h",
  as_of: "2025-06-29T04:00:00Z",
  dataset_version: "MOCK_DATA_ONLY",
  lookback_days: 30,
  snapshot_interval_days: 2,
  first_snapshot_at: "2025-06-01T00:00:00Z",
  last_snapshot_at: "2025-06-19T00:00:00Z",
  candidate_snapshot_count: 10,
  eligible_snapshot_count: 9,
  excluded_incomplete_profile_count: 1,
  excluded_incomplete_outcome_count: 0,
  scores: [
    {
      label: "POC",
      eligible_snapshot_count: 9,
      no_touch_count: 3,
      touch_count: 6,
      sample_count: 4,
      positive_count: 2,
      negative_count: 2,
      unresolved_count: 2,
      positive_rate: null,
      ci_low: null,
      ci_high: null,
      status: "insufficient_evidence",
    },
    {
      label: "VAH",
      eligible_snapshot_count: 9,
      no_touch_count: 4,
      touch_count: 5,
      sample_count: 3,
      positive_count: 1,
      negative_count: 2,
      unresolved_count: 2,
      positive_rate: null,
      ci_low: null,
      ci_high: null,
      status: "insufficient_evidence",
    },
    {
      label: "VAL",
      eligible_snapshot_count: 9,
      no_touch_count: 5,
      touch_count: 4,
      sample_count: 3,
      positive_count: 2,
      negative_count: 1,
      unresolved_count: 1,
      positive_rate: null,
      ci_low: null,
      ci_high: null,
      status: "insufficient_evidence",
    },
  ],
  status: "insufficient_evidence",
  disclaimer: EDUCATIONAL_DISCLAIMER,
};

/**
 * Contract-specified synthetic saved Bias Check history record.
 */
export const biasCheckHistorySynthetic: AccountDataItem<BiasCheckHistoryRecord> = {
  item_id: "bias-check:synthetic-001",
  data: {
    schema_version: 1,
    kind: "bias_check",
    saved_at: "2000-01-13T02:00:00Z",
    response: {
      symbol: "BTC/USDT",
      source_timeframe: "1h",
      direction: "long",
      entered_at: "2000-01-12T12:00:00Z",
      entry_price: 100,
      atr_at_entry: 2,
      target_atr: 1,
      invalidation_atr: 1,
      horizon_bars: 24,
      target_price: 102,
      invalidation_price: 98,
      status: "target_hit",
      resolved_at: "2000-01-12T14:00:00Z",
      bars_observed: 2,
      favorable_excursion_atr: 1.2,
      adverse_excursion_atr: 0.2,
      comparison: {
        session: "asia",
        n: 40,
        target_hits: 22,
        invalidations: 18,
        ambiguous: 0,
        unresolved: 0,
        data_gaps: 0,
        target_rate: {
          n: 40,
          events: 22,
          rate: 0.55,
          ci_low: 0.4,
          ci_high: 0.69,
          status: "ok",
        },
        target_rate_bootstrap_95: { low: 0.36, high: 0.72 },
        median_bars_to_resolution: 6,
        median_adverse_excursion_atr: 0.4,
        definition: "Synthetic fixture definition.",
      },
      dataset_version: SYNTHETIC_DATASET_VERSION,
      as_of: "2000-01-13T00:00:00Z",
      note: "Synthetic saved snapshot example.",
      disclaimer: EDUCATIONAL_DISCLAIMER,
    },
  },
};

function makeOkRate(n: number, events: number): RateStatistic {
  if (n < 30) {
    return {
      n,
      events,
      rate: null,
      ci_low: null,
      ci_high: null,
      status: "insufficient_evidence",
    };
  }
  const rate = Math.round((events / n) * 10000) / 10000;
  const margin = Math.round((1.96 * Math.sqrt((rate * (1 - rate)) / n)) * 10000) / 10000;
  return {
    n,
    events,
    rate,
    ci_low: Math.max(0, Math.round((rate - margin) * 10000) / 10000),
    ci_high: Math.min(1, Math.round((rate + margin) * 10000) / 10000),
    status: "ok",
  };
}

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;

function resolveAsOfMs(asOf?: string): number {
  const parsed = asOf ? Date.parse(asOf) : Number.NaN;
  return Number.isNaN(parsed) ? Date.parse(MOCK_AS_OF_UTC) : parsed;
}

function shiftIsoHours(baseMs: number, deltaHours: number): string {
  return new Date(baseMs + deltaHours * HOUR_MS).toISOString();
}

function previousUtcWeekBounds(baseMs: number): {
  startIso: string;
  endIso: string;
  label: string;
} {
  const d = new Date(baseMs);
  const utcDayStartMs = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate(),
  );
  // Monday = 0, Sunday = 6
  const daysSinceMonday = (d.getUTCDay() + 6) % 7;
  const thisMondayMs = utcDayStartMs - daysSinceMonday * DAY_MS;
  const prevMondayMs = thisMondayMs - 7 * DAY_MS;
  const prevSundayMs = thisMondayMs - DAY_MS;
  const startDate = new Date(prevMondayMs).toISOString().slice(0, 10);
  const endDate = new Date(prevSundayMs).toISOString().slice(0, 10);
  return {
    startIso: new Date(prevMondayMs).toISOString(),
    endIso: new Date(thisMondayMs).toISOString(),
    label: `UTC Week ${startDate}..${endDate}`,
  };
}

function previousUtcMonthBounds(baseMs: number): {
  startIso: string;
  endIso: string;
  label: string;
} {
  const d = new Date(baseMs);
  const thisMonthStartMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const prevMonthStartMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1);
  const prevMonthLabel = new Date(prevMonthStartMs).toISOString().slice(0, 7);
  return {
    startIso: new Date(prevMonthStartMs).toISOString(),
    endIso: new Date(thisMonthStartMs).toISOString(),
    label: `UTC Month ${prevMonthLabel}`,
  };
}

export function buildSyntheticDailyStatistics(params: {
  symbol: string;
  asOf?: string;
  minVolatilityPct?: number;
  maxVolatilityPct?: number;
  targetAtr?: number;
}): DailyStatisticsResponse {
  const asOf = params.asOf ?? MOCK_AS_OF_UTC;
  const asOfMs = resolveAsOfMs(asOf);
  const targetAtr = params.targetAtr ?? 1.0;

  // Narrow volatility filters demonstrate the API's N < 30 insufficient-evidence state
  if (
    params.minVolatilityPct !== undefined &&
    params.maxVolatilityPct !== undefined &&
    params.maxVolatilityPct - params.minVolatilityPct < 0.5
  ) {
    return {
      ...dailyStatisticsLowN,
      symbol: params.symbol,
      as_of: asOf,
      min_volatility_pct: params.minVolatilityPct,
      max_volatility_pct: params.maxVolatilityPct,
      target_time: {
        ...dailyStatisticsLowN.target_time,
        target_atr: targetAtr,
      },
    };
  }

  const isEth = params.symbol.startsWith("ETH");
  const totalDays = isEth ? 360 : 380;
  const bullEvents = isEth ? 186 : 204;
  const dataEndDate = new Date(asOfMs - DAY_MS).toISOString().slice(0, 10);
  const dataStartDate = new Date(asOfMs - (totalDays + 1) * DAY_MS)
    .toISOString()
    .slice(0, 10);

  return {
    symbol: params.symbol,
    source_timeframe: "1h",
    timezone: "UTC",
    as_of: asOf,
    dataset_version: SYNTHETIC_DATASET_VERSION,
    data_start: dataStartDate,
    data_end: dataEndDate,
    sample_count: totalDays,
    status: "ok",
    bullish_close: makeOkRate(totalDays, bullEvents),
    bearish_or_flat_close: makeOkRate(totalDays, totalDays - bullEvents),
    flat_days: 2,
    weekday: [
      { period: "Monday", n: 54, bullish_close: makeOkRate(54, 30) },
      { period: "Tuesday", n: 54, bullish_close: makeOkRate(54, 28) },
      { period: "Wednesday", n: 54, bullish_close: makeOkRate(54, 27) },
      { period: "Thursday", n: 54, bullish_close: makeOkRate(54, 29) },
      { period: "Friday", n: 54, bullish_close: makeOkRate(54, 31) },
      { period: "Saturday", n: 55, bullish_close: makeOkRate(55, 29) },
      { period: "Sunday", n: 55, bullish_close: makeOkRate(55, 30) },
    ],
    month: [
      { period: "January", n: 31, bullish_close: makeOkRate(31, 17) },
      { period: "February", n: 28, bullish_close: makeOkRate(28, 15) },
      { period: "March", n: 31, bullish_close: makeOkRate(31, 18) },
      { period: "April", n: 30, bullish_close: makeOkRate(30, 14) },
    ],
    time_of_high_utc: [
      { hour_utc: 0, occurrence: makeOkRate(totalDays, 32) },
      { hour_utc: 14, occurrence: makeOkRate(totalDays, 44) },
      { hour_utc: 20, occurrence: makeOkRate(totalDays, 38) },
    ],
    time_of_low_utc: [
      { hour_utc: 2, occurrence: makeOkRate(totalDays, 36) },
      { hour_utc: 13, occurrence: makeOkRate(totalDays, 41) },
      { hour_utc: 21, occurrence: makeOkRate(totalDays, 30) },
    ],
    open_range_distance: {
      n: totalDays,
      high_atr_median: 0.62,
      high_atr_p25: 0.34,
      high_atr_p75: 0.98,
      low_atr_median: 0.58,
      low_atr_p25: 0.31,
      low_atr_p75: 0.91,
      status: "ok",
    },
    target_time: {
      target_atr: targetAtr,
      upper: {
        hit_rate: makeOkRate(totalDays, Math.max(40, Math.round(totalDays * (0.44 / Math.sqrt(targetAtr))))),
        median_hours_to_target: Math.round((8.5 * targetAtr) * 10) / 10,
        hit_time_sample_count: 142,
      },
      lower: {
        hit_rate: makeOkRate(totalDays, Math.max(35, Math.round(totalDays * (0.41 / Math.sqrt(targetAtr))))),
        median_hours_to_target: Math.round((9.2 * targetAtr) * 10) / 10,
        hit_time_sample_count: 131,
      },
    },
    sessions: [
      {
        session: "Asia",
        start_hour_utc: 0,
        end_hour_utc: 8,
        daily_high: makeOkRate(totalDays, 96),
        daily_low: makeOkRate(totalDays, 108),
      },
      {
        session: "London",
        start_hour_utc: 8,
        end_hour_utc: 13,
        daily_high: makeOkRate(totalDays, 74),
        daily_low: makeOkRate(totalDays, 79),
      },
      {
        session: "New York",
        start_hour_utc: 13,
        end_hour_utc: 21,
        daily_high: makeOkRate(totalDays, 152),
        daily_low: makeOkRate(totalDays, 141),
      },
      {
        session: "Remainder",
        start_hour_utc: 21,
        end_hour_utc: 24,
        daily_high: makeOkRate(totalDays, 58),
        daily_low: makeOkRate(totalDays, 52),
      },
    ],
    eligible_days_before_volatility_filter: totalDays + 15,
    excluded_partial_days: 1,
    excluded_incomplete_days: 0,
    excluded_atr_warmup_days: 14,
    min_volatility_pct: params.minVolatilityPct ?? null,
    max_volatility_pct: params.maxVolatilityPct ?? null,
    volatility_definition:
      "Prior 14 complete daily candles mean true range divided by prior close (%). Synthetic mock fixture.",
    multiple_comparison_warning:
      "Breakdown statistics across multiple weekdays, months, hours, and filters increase false-discovery risk; treat subgroup differences cautiously.",
    disclaimer: EDUCATIONAL_DISCLAIMER,
  };
}

export function buildSyntheticDailyBias(
  symbol: string,
  asOf = MOCK_AS_OF_UTC,
): DailyBiasResponse {
  const isEth = symbol.startsWith("ETH");
  return {
    symbol,
    source_timeframe: "1h",
    timezone: "UTC",
    as_of: asOf,
    dataset_version: SYNTHETIC_DATASET_VERSION,
    status: "model_pending",
    train_start: "2021-01-16",
    train_end: "2024-06-30",
    validation_start: "2024-07-01",
    validation_end: "2025-06-30",
    train_sample_count: 1168,
    validation_sample_count: 365,
    calibration_start: "2024-07-01",
    calibration_end: "2024-12-29",
    calibration_sample_count: 182,
    evaluation_start: "2024-12-30",
    evaluation_end: "2025-06-30",
    evaluation_sample_count: 183,
    baselines: [
      {
        name: "training_base_rate",
        training_bullish_rate: isEth ? 0.512 : 0.521,
        validation_accuracy: makeOkRate(183, isEth ? 93 : 95),
        validation_accuracy_bootstrap_95: { low: 0.4426, high: 0.5956 },
      },
      {
        name: "previous_day_persistence",
        training_bullish_rate: null,
        validation_accuracy: makeOkRate(183, isEth ? 88 : 91),
        validation_accuracy_bootstrap_95: { low: 0.4208, high: 0.5738 },
      },
    ],
    prediction_probability_bullish: null,
    model_status: "not_trained",
    label_definition:
      "Complete UTC day bullish when close > open; bearish or flat otherwise (synthetic mock).",
    feature_definition:
      "Prior closed daily returns (1/3/7d), prior 14d ATR%, prior range/direction, UTC weekday/month (synthetic mock).",
    disclaimer: EDUCATIONAL_DISCLAIMER,
  };
}

export function buildSyntheticBiasCheck(params: {
  symbol: string;
  direction: "long" | "short";
  entered_at: string;
  entry_price: number;
  target_atr?: number;
  invalidation_atr?: number;
  horizon?: number;
}): BiasCheckResponse {
  const isEth = params.symbol.startsWith("ETH");
  const atr = isEth ? 42.5 : 850.0;
  const targetAtr = params.target_atr ?? 1.0;
  const invalidationAtr = params.invalidation_atr ?? 1.0;
  const horizon = params.horizon ?? 24;
  const sign = params.direction === "long" ? 1 : -1;
  const targetPrice = Math.round((params.entry_price + sign * targetAtr * atr) * 100) / 100;
  const invalidationPrice =
    Math.round((params.entry_price - sign * invalidationAtr * atr) * 100) / 100;

  return {
    symbol: params.symbol,
    source_timeframe: "1h",
    direction: params.direction,
    entered_at: params.entered_at,
    entry_price: params.entry_price,
    atr_at_entry: atr,
    target_atr: targetAtr,
    invalidation_atr: invalidationAtr,
    horizon_bars: horizon,
    target_price: targetPrice,
    invalidation_price: invalidationPrice,
    status: params.direction === "long" ? "target_hit" : "unresolved",
    resolved_at: params.direction === "long" ? MOCK_AS_OF_UTC : null,
    bars_observed: params.direction === "long" ? 11 : horizon,
    favorable_excursion_atr: params.direction === "long" ? 1.18 : 0.64,
    adverse_excursion_atr: params.direction === "long" ? 0.42 : 0.77,
    comparison: {
      session: "New York",
      n: 140,
      target_hits: 58,
      invalidations: 54,
      ambiguous: 6,
      unresolved: 22,
      data_gaps: 0,
      target_rate: makeOkRate(112, 58),
      target_rate_bootstrap_95: { low: 0.4286, high: 0.6071 },
      median_bars_to_resolution: 10.5,
      median_adverse_excursion_atr: 0.56,
      definition:
        "Prior fully observed 1h examples in the same UTC session with identical ATR rules (synthetic mock).",
    },
    dataset_version: SYNTHETIC_DATASET_VERSION,
    as_of: MOCK_AS_OF_UTC,
    note: "Synthetic mock comparison only; descriptive session baseline, not a trading recommendation.",
    disclaimer: EDUCATIONAL_DISCLAIMER,
  };
}

export function buildSyntheticKeyLevels(params: {
  symbol: string;
  asOf?: string;
  includeOptionalFibonacci?: boolean;
}): KeyLevelsResponse {
  const isEth = params.symbol.startsWith("ETH");
  const base = isEth ? 3420 : 94800;
  const step = isEth ? 60 : 1200;
  const asOf = params.asOf ?? MOCK_AS_OF_UTC;
  const asOfMs = resolveAsOfMs(asOf);
  const prevWeek = previousUtcWeekBounds(asOfMs);
  const prevMonth = previousUtcMonthBounds(asOfMs);
  const includeOpt = Boolean(params.includeOptionalFibonacci);

  const defaultFibs = [
    { ratio: 0.5, label: "Fib 0.500", price: Math.round((base - step * 0.1) * 100) / 100 },
    { ratio: 0.618, label: "Fib 0.618", price: Math.round((base - step * 0.32) * 100) / 100 },
    { ratio: 0.75, label: "Fib 0.750", price: Math.round((base - step * 0.56) * 100) / 100 },
  ];
  const optionalFibs = [
    { ratio: 0.236, label: "Fib 0.236", price: Math.round((base + step * 0.38) * 100) / 100 },
    { ratio: 0.382, label: "Fib 0.382", price: Math.round((base + step * 0.12) * 100) / 100 },
    { ratio: 0.786, label: "Fib 0.786", price: Math.round((base - step * 0.63) * 100) / 100 },
  ];
  const levels = includeOpt
    ? [...defaultFibs, ...optionalFibs].sort((a, b) => a.ratio - b.ratio)
    : defaultFibs;

  return {
    symbol: params.symbol,
    source_timeframe: "1h",
    as_of: asOf,
    dataset_version: SYNTHETIC_DATASET_VERSION,
    utc_day: new Date(asOfMs).toISOString().slice(0, 10),
    daily_pivot_status: "complete",
    daily_pivots: [
      {
        label: "P1",
        pivot_type: "low",
        price: base - step * 0.85,
        zone_lower: base - step * 0.9,
        zone_upper: base - step * 0.72,
        zone_definition: "pivot_candle_high_low",
        pivot_time: shiftIsoHours(asOfMs, -18),
        confirmed_at: shiftIsoHours(asOfMs, -15),
      },
      {
        label: "P2",
        pivot_type: "high",
        price: base + step * 0.78,
        zone_lower: base + step * 0.64,
        zone_upper: base + step * 0.82,
        zone_definition: "pivot_candle_high_low",
        pivot_time: shiftIsoHours(asOfMs, -6),
        confirmed_at: shiftIsoHours(asOfMs, -3),
      },
    ],
    reference_levels: [
      {
        level_id: "prev_week_high",
        level_type: "previous_week",
        label: "Previous Week High",
        price: base + step * 1.4,
        source_timeframe: "1h",
        source_range_start: prevWeek.startIso,
        source_range_end: prevWeek.endIso,
        source_range_label: prevWeek.label,
        source_complete: true,
        known_at: prevWeek.endIso,
      },
      {
        level_id: "prev_week_low",
        level_type: "previous_week",
        label: "Previous Week Low",
        price: base - step * 1.3,
        source_timeframe: "1h",
        source_range_start: prevWeek.startIso,
        source_range_end: prevWeek.endIso,
        source_range_label: prevWeek.label,
        source_complete: true,
        known_at: prevWeek.endIso,
      },
      {
        level_id: "prev_month_close",
        level_type: "previous_month",
        label: "Previous Month Close",
        price: base - step * 0.4,
        source_timeframe: "1h",
        source_range_start: prevMonth.startIso,
        source_range_end: prevMonth.endIso,
        source_range_label: prevMonth.label,
        source_complete: true,
        known_at: prevMonth.endIso,
      },
      {
        level_id: "confirmed_swing_high",
        level_type: "confirmed_swing",
        label: "Latest Confirmed Swing High",
        price: base + step * 0.92,
        source_timeframe: "1h",
        source_range_start: shiftIsoHours(asOfMs, -33),
        source_range_end: shiftIsoHours(asOfMs, -3),
        source_range_label: "Confirmed 1h swing pivot",
        source_complete: true,
        known_at: shiftIsoHours(asOfMs, -3),
      },
    ],
    fibonacci: {
      status: "available",
      direction: "up",
      source_range_label: "1h confirmed swing low -> swing high",
      first_anchor: {
        pivot_type: "low",
        price: base - step * 0.95,
        pivot_time: shiftIsoHours(asOfMs, -37),
        confirmed_at: shiftIsoHours(asOfMs, -34),
      },
      second_anchor: {
        pivot_type: "high",
        price: base + step * 0.85,
        pivot_time: shiftIsoHours(asOfMs, -6),
        confirmed_at: shiftIsoHours(asOfMs, -3),
      },
      levels,
      includes_optional_levels: includeOpt,
    },
    disclaimer: EDUCATIONAL_DISCLAIMER,
  };
}

export function buildSyntheticVolumeProfile(params: {
  symbol: string;
  timeframe: "4h" | "1d";
  asOf?: string;
  lookbackDays?: number;
  binCount?: number;
  valueAreaFraction?: number;
}): VolumeProfileResponse {
  const isEth = params.symbol.startsWith("ETH");
  const base = isEth ? 3420 : 94800;
  const span = isEth ? 320 : 6400;
  const binCount = params.binCount ?? 24;
  const lookbackDays = params.lookbackDays ?? 30;
  const vaFraction = params.valueAreaFraction ?? 0.7;
  const low = base - span / 2;
  const binWidth = span / binCount;

  const rawWeights = Array.from({ length: binCount }, (_, idx) => {
    const center = (idx + 0.5) / binCount;
    return 0.25 + Math.exp(-Math.pow((center - 0.52) / 0.2, 2)) * 1.4 + (idx === 4 ? 0.6 : 0);
  });
  const totalWeight = rawWeights.reduce((acc, w) => acc + w, 0);
  const totalVolume = isEth ? 185000 : 64200;

  const bins: VolumeProfileBin[] = rawWeights.map((w, idx) => {
    const share = w / totalWeight;
    return {
      index: idx,
      price_low: Math.round((low + idx * binWidth) * 100) / 100,
      price_high: Math.round((low + (idx + 1) * binWidth) * 100) / 100,
      allocated_volume: Math.round(totalVolume * share * 100) / 100,
      volume_share: Math.round(share * 10000) / 10000,
    };
  });

  const pocBin = bins.reduce((best, cur) =>
    cur.allocated_volume > best.allocated_volume ? cur : best,
  );
  const valBin = bins[Math.max(0, Math.floor(binCount * 0.3))];
  const vahBin = bins[Math.min(binCount - 1, Math.floor(binCount * 0.72))];
  const expectedCandles = params.timeframe === "4h" ? lookbackDays * 6 : lookbackDays;

  const toLevel = (label: string, b: VolumeProfileBin) => ({
    label,
    price: Math.round(((b.price_low + b.price_high) / 2) * 100) / 100,
    bin_low: b.price_low,
    bin_high: b.price_high,
    allocated_volume: b.allocated_volume,
    volume_share: b.volume_share,
  });

  const asOf = params.asOf ?? MOCK_AS_OF_UTC;
  const asOfMs = resolveAsOfMs(asOf);
  const rangeStartIso = new Date(asOfMs - lookbackDays * DAY_MS).toISOString();

  return {
    symbol: params.symbol,
    timeframe: params.timeframe,
    as_of: asOf,
    dataset_version: SYNTHETIC_DATASET_VERSION,
    requested_range_start: rangeStartIso,
    source_range_start: rangeStartIso,
    source_range_end: asOf,
    source_range_label: `Trailing ${lookbackDays}d (${params.timeframe} OHLCV allocation)`,
    source_candle_count: expectedCandles,
    expected_candle_count: expectedCandles,
    missing_candle_count: 0,
    source_complete: true,
    source_volume: totalVolume,
    allocated_volume: totalVolume,
    volume_conservation_error: 0,
    value_area_fraction: vaFraction,
    bin_count: binCount,
    price_low: low,
    price_high: low + span,
    poc: toLevel("POC", pocBin),
    vah: toLevel("VAH", vahBin),
    val: toLevel("VAL", valBin),
    high_volume_nodes: [toLevel("HVN 1", pocBin), toLevel("HVN 2", bins[Math.min(4, binCount - 1)])],
    low_volume_nodes: [toLevel("LVN 1", bins[0])],
    bins,
    disclaimer: EDUCATIONAL_DISCLAIMER,
  };
}

function makeProfileReactionScore(
  label: "POC" | "VAH" | "VAL",
  eligibleSnapshotCount: number,
  noTouchCount: number,
  positiveCount: number,
  negativeCount: number,
  unresolvedCount: number,
): ProfileReactionScore {
  const sampleCount = positiveCount + negativeCount;
  const touchCount = sampleCount + unresolvedCount;
  const stat = makeOkRate(sampleCount, positiveCount);
  return {
    label,
    eligible_snapshot_count: eligibleSnapshotCount,
    no_touch_count: noTouchCount,
    touch_count: touchCount,
    sample_count: sampleCount,
    positive_count: positiveCount,
    negative_count: negativeCount,
    unresolved_count: unresolvedCount,
    positive_rate: stat.rate,
    ci_low: stat.ci_low,
    ci_high: stat.ci_high,
    status: stat.status,
  };
}

export function buildSyntheticProfileReactions(params: {
  symbol: string;
  timeframe: "4h" | "1d";
  asOf?: string;
  lookbackDays?: number;
}): ProfileReactionsResponse {
  const lookbackDays = params.lookbackDays ?? 30;
  const asOf = params.asOf ?? MOCK_AS_OF_UTC;
  const asOfMs = resolveAsOfMs(asOf);
  const lastSnapDayMs =
    Date.UTC(
      new Date(asOfMs).getUTCFullYear(),
      new Date(asOfMs).getUTCMonth(),
      new Date(asOfMs).getUTCDate(),
    ) -
    2 * DAY_MS;

  if (lookbackDays <= 14) {
    return {
      ...profileReactionsInsufficient,
      symbol: params.symbol,
      timeframe: params.timeframe,
      as_of: asOf,
      lookback_days: lookbackDays,
      first_snapshot_at: new Date(lastSnapDayMs - 18 * DAY_MS).toISOString(),
      last_snapshot_at: new Date(lastSnapDayMs).toISOString(),
    };
  }

  const isEth = params.symbol.startsWith("ETH");
  const eligible = 64;
  const scores: ProfileReactionScore[] = [
    makeProfileReactionScore("POC", eligible, 14, isEth ? 23 : 25, isEth ? 19 : 17, 8),
    makeProfileReactionScore("VAH", eligible, 20, isEth ? 18 : 20, isEth ? 16 : 14, 10),
    makeProfileReactionScore("VAL", eligible, 30, isEth ? 13 : 14, isEth ? 11 : 10, 10),
  ];

  const anyOk = scores.some((s) => s.status === "ok");
  return {
    symbol: params.symbol,
    timeframe: params.timeframe,
    as_of: asOf,
    dataset_version: SYNTHETIC_DATASET_VERSION,
    lookback_days: lookbackDays,
    snapshot_interval_days: 2,
    first_snapshot_at: new Date(lastSnapDayMs - 126 * DAY_MS).toISOString(),
    last_snapshot_at: new Date(lastSnapDayMs).toISOString(),
    candidate_snapshot_count: 68,
    eligible_snapshot_count: eligible,
    excluded_incomplete_profile_count: 3,
    excluded_incomplete_outcome_count: 1,
    scores,
    status: anyOk ? "ok" : "insufficient_evidence",
    disclaimer: EDUCATIONAL_DISCLAIMER,
  };
}

export function buildSyntheticFractals(
  symbol: string,
  timeframe: Timeframe,
  asOf = MOCK_AS_OF_UTC,
): FractalsResponse {
  const isEth = symbol.startsWith("ETH");
  const base = isEth ? 3420 : 94800;
  const atr = isEth ? 44 : 860;
  const baseMs = Date.parse(asOf) || Date.parse(MOCK_AS_OF_UTC);

  const buildGroupPath = (dir: 1 | -1) =>
    Array.from({ length: 7 }, (_, idx) => {
      const step = idx * 4;
      const mult = Math.round(dir * (0.18 * idx) * 1000) / 1000;
      const q25 = Math.round((mult - 0.35) * 1000) / 1000;
      const q75 = Math.round((mult + 0.35) * 1000) / 1000;
      return {
        step,
        timestamp: new Date(baseMs + step * 3600 * 1000).toISOString(),
        median_atr_multiple: mult,
        q25_atr_multiple: q25,
        q75_atr_multiple: q75,
        median_price: Math.round((base + mult * atr) * 100) / 100,
        q25_price: Math.round((base + q25 * atr) * 100) / 100,
        q75_price: Math.round((base + q75 * atr) * 100) / 100,
      };
    });

  return {
    schema_version: "1.0",
    dataset_version: SYNTHETIC_DATASET_VERSION,
    symbol,
    timeframe,
    as_of: asOf,
    method: "z_normalized_close_window_euclidean",
    window_candles: 48,
    horizon_candles: 24,
    status: "ok",
    summary: {
      n: 48,
      up_share: 0.5417,
      ci_low: 0.4029,
      ci_high: 0.6743,
      median_forward_return: 0.0048,
      status: "ok",
      nearest_analog_timestamps: [
        "2024-03-14T16:00:00Z",
        "2023-11-08T09:00:00Z",
        "2024-08-21T19:00:00Z",
      ],
    },
    analogs: [
      {
        timestamp: "2024-03-14T16:00:00Z",
        distance: 0.412,
        forward_return: 0.0142,
        outcome: "up",
        is_up: true,
        path: [
          { step: 0, timestamp: asOf, atr_multiple: 0, price: base },
          {
            step: 24,
            timestamp: new Date(baseMs + 24 * 3600 * 1000).toISOString(),
            atr_multiple: 1.05,
            price: Math.round((base + 1.05 * atr) * 100) / 100,
          },
        ],
      },
      {
        timestamp: "2023-11-08T09:00:00Z",
        distance: 0.489,
        forward_return: -0.0091,
        outcome: "down",
        is_up: false,
        path: [
          { step: 0, timestamp: asOf, atr_multiple: 0, price: base },
          {
            step: 24,
            timestamp: new Date(baseMs + 24 * 3600 * 1000).toISOString(),
            atr_multiple: -0.78,
            price: Math.round((base - 0.78 * atr) * 100) / 100,
          },
        ],
      },
    ],
    outcome_groups: [
      {
        outcome: "up",
        n: 26,
        status: "insufficient_evidence",
        path: buildGroupPath(1),
      },
      {
        outcome: "down",
        n: 22,
        status: "insufficient_evidence",
        path: buildGroupPath(-1),
      },
    ],
    label:
      "Historical analog paths describe prior observations; they are not forecasts.",
    disclaimer: EDUCATIONAL_DISCLAIMER,
    unavailable_reason: null,
  };
}
