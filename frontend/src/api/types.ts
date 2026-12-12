export type Timeframe = "5m" | "15m" | "1h" | "4h" | "1d";
export type UserRole = "admin" | "user";

export type AuthTokens = {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
};

export type UserResponse = {
  id: number | string;
  username: string;
  role: UserRole;
};

export type CredentialsRequest = {
  username: string;
  password: string;
};

export type BootstrapAdminRequest = CredentialsRequest & {
  bootstrap_token: string;
};

export type RefreshRequest = {
  refresh_token: string;
};

export type DeleteAccountRequest = {
  password: string;
};

export type HealthResponse = {
  status: string;
};

export type SymbolsResponse = {
  symbols: string[];
  timeframes: Timeframe[];
};

export type TimeframeAvailability = {
  timeframe: Timeframe;
  available: boolean;
  earliest_closed_at: string | null;
  latest_closed_at: string | null;
};

export type SymbolAvailability = {
  symbol: string;
  available_timeframes: Timeframe[];
  timeframes: TimeframeAvailability[];
};

export type SymbolsAvailabilityResponse = {
  dataset_version: string | null;
  history_cutoff: string;
  symbols: SymbolAvailability[];
};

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

export type FeatureRow = Candle &
  Record<string, string | number | boolean | null>;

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

export type AnalogSummary = {
  n: number;
  up_share: number | null;
  ci_low: number | null;
  ci_high: number | null;
  median_forward_return: number | null;
  status: string;
  nearest_analog_timestamps: string[];
};

export type AnalogsResponse = {
  symbol: string;
  timeframe: Timeframe;
  as_of: string;
  summary: AnalogSummary;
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

export type FractalAnalog = Analog & {
  path: FractalPathPoint[];
};

export type FractalOutcomeGroup = {
  outcome: "up" | "down" | string;
  n: number;
  status: "ok" | "insufficient_evidence" | string;
  path: FractalDistributionPoint[];
};

export type FractalsResponse = {
  schema_version: string;
  dataset_version: string;
  symbol: string;
  timeframe: Timeframe;
  as_of: string;
  method: "z_normalized_close_window_euclidean" | string;
  window_candles: number;
  horizon_candles: number;
  status: "ok" | "insufficient_evidence" | string;
  summary: AnalogSummary;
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

export type HourStatistic = {
  hour_utc: number;
  occurrence: RateStatistic;
};

export type SessionStatistic = {
  session: string;
  start_hour_utc: number;
  end_hour_utc: number;
  daily_high: RateStatistic;
  daily_low: RateStatistic;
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

export type FibonacciAnchor = {
  pivot_type: "high" | "low";
  price: number;
  pivot_time: string;
  confirmed_at: string;
};

export type FibonacciLevel = {
  ratio: number;
  label: string;
  price: number;
};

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
    first_anchor: FibonacciAnchor | null;
    second_anchor: FibonacciAnchor | null;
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

export type ProfileReactionScore = {
  label: "POC" | "VAH" | "VAL";
  eligible_snapshot_count: number;
  no_touch_count: number;
  touch_count: number;
  sample_count: number;
  positive_count: number;
  negative_count: number;
  unresolved_count: number;
  positive_rate: number | null;
  ci_low: number | null;
  ci_high: number | null;
  status: "ok" | "insufficient_evidence";
};

export type ProfileReactionsResponse = {
  symbol: string;
  timeframe: "4h" | "1d";
  as_of: string;
  dataset_version: string;
  lookback_days: number;
  snapshot_interval_days: number;
  first_snapshot_at: string | null;
  last_snapshot_at: string | null;
  candidate_snapshot_count: number;
  eligible_snapshot_count: number;
  excluded_incomplete_profile_count: number;
  excluded_incomplete_outcome_count: number;
  scores: ProfileReactionScore[];
  status: "ok" | "insufficient_evidence";
  disclaimer: string;
};

export type BootstrapInterval = {
  low: number | null;
  high: number | null;
};

export type DailyBiasBaseline = {
  name: "training_base_rate" | "previous_day_persistence";
  training_bullish_rate: number | null;
  validation_accuracy: RateStatistic;
  validation_accuracy_bootstrap_95: BootstrapInterval;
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
  baselines: DailyBiasBaseline[];
  prediction_probability_bullish: null;
  model_status: "not_trained" | "artifact_unavailable";
  label_definition: string;
  feature_definition: string;
  disclaimer: string;
};

export type BiasCheckComparison = {
  session: string;
  n: number;
  target_hits: number;
  invalidations: number;
  ambiguous: number;
  unresolved: number;
  data_gaps: number;
  target_rate: RateStatistic;
  target_rate_bootstrap_95: BootstrapInterval;
  median_bars_to_resolution: number | null;
  median_adverse_excursion_atr: number | null;
  definition: string;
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
  comparison: BiasCheckComparison;
  dataset_version: string;
  as_of: string;
  note: string;
  disclaimer: string;
};

export type BiasCheckHistoryRecord = {
  schema_version: 1;
  kind: "bias_check";
  saved_at: string;
  response: BiasCheckResponse;
};

export type PivotPoint = {
  price: number | null;
  time: string | null;
};

export type FvgEntry = {
  lower: number | null;
  upper: number | null;
  status: string | null;
  time: string | null;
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
  indicators: {
    ema_20: number | null;
    ema_50: number | null;
    rsi_14: number | null;
    atr_14: number | null;
    bollinger_upper: number | null;
    bollinger_middle: number | null;
    bollinger_lower: number | null;
    percent_b: number | null;
    bandwidth: number | null;
    [key: string]: number | null;
  };
  structure: {
    trend_state: string;
    last_high_structure: string | null;
    last_low_structure: string | null;
    bullish_bos: boolean;
    bearish_bos: boolean;
    last_confirmed_pivot_high?: PivotPoint;
    last_confirmed_pivot_low?: PivotPoint;
  };
  levels: {
    previous_week_high: number | null;
    previous_week_low: number | null;
    previous_week_close: number | null;
    close_to_previous_week_high_atr: number | null;
    close_to_previous_week_low_atr: number | null;
    close_to_previous_week_close_atr: number | null;
  };
  imbalance: Record<string, FvgEntry>;
  liquidity: {
    equal_highs: boolean;
    equal_highs_level: number | null;
    equal_highs_pivot_count: number | null;
    equal_lows: boolean;
    equal_lows_level: number | null;
    equal_lows_pivot_count: number | null;
  };
  zones: Zone[];
  analogs: AnalogSummary;
  data_quality: {
    is_warmup: boolean;
    gap_in_lookback: boolean;
  };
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
  feature_driver_evidence: Array<{
    feature: string;
    impact: number;
    scale: string;
  }>;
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
  models: Record<
    string,
    {
      metrics: Record<string, unknown>;
      bootstrap_95_percent_intervals: Record<
        string,
        { low: number | null; high: number | null }
      >;
      seed_metrics_mean_std?: Record<
        string,
        { mean: number; std: number }
      > | null;
    }
  >;
};

export type AccountDataCategory =
  | "preferences"
  | "drawings"
  | "layouts"
  | "watchlists"
  | "notes"
  | "reading_history"
  | "indicator_sets";

export type AccountDataItem<T = Record<string, unknown>> = {
  item_id: string;
  data: T;
};

export type AccountDataList<T = Record<string, unknown>> = {
  category: AccountDataCategory;
  items: AccountDataItem<T>[];
};

export type AccountDataWrite<T = Record<string, unknown>> = {
  data: T;
};

export type AccountExport = {
  username: string;
  role: UserRole;
  preferences: Record<string, unknown>;
  data: Record<
    Exclude<AccountDataCategory, "preferences">,
    Array<{ id: string; data: Record<string, unknown> }>
  >;
};

export type IndicatorParameterSchema = {
  id: string;
  type: "integer" | "number" | "boolean" | "enum";
  default: number | string | boolean;
  min?: number;
  max?: number;
  options?: string[];
};

export type IndicatorOutputSchema = {
  id: string;
  name: string;
  render: "line" | "histogram" | "area" | "points";
  placement: "overlay" | "pane";
  unit: "price" | "value" | "volume" | "percent";
};

export type IndicatorDefinition = {
  id: string;
  name: string;
  description: string;
  parameters: IndicatorParameterSchema[];
  outputs: IndicatorOutputSchema[];
};

export type IndicatorRegistryResponse = {
  schema_version: string;
  indicators: IndicatorDefinition[];
};

export type IndicatorSelection = {
  id: string;
  instance_id: string;
  params: Record<string, number | string | boolean>;
};

export type IndicatorSeriesRequest = {
  symbol: string;
  timeframe: Timeframe;
  limit?: number;
  end?: string;
  indicators: IndicatorSelection[];
};

export type IndicatorSeriesResponse = {
  symbol: string;
  timeframe: Timeframe;
  as_of: string;
  dataset_version: string;
  series: Array<{
    indicator_id: string;
    instance_id: string;
    outputs: Array<{
      output_id: string;
      points: Array<{ timestamp: string; value: number | null }>;
    }>;
  }>;
};

export type IndicatorExplanationRequest = {
  symbol: string;
  timeframe: Timeframe;
  as_of?: string;
  indicators: IndicatorSelection[];
};

export type IndicatorExplanationResponse = {
  symbol: string;
  timeframe: Timeframe;
  as_of: string;
  sections: Array<{ indicator_id: string; text: string }>;
  disclaimer: string;
};

export type ApiValidationDetailItem = {
  type: string;
  loc: Array<string | number>;
  msg: string;
};

export type ApiErrorBody = {
  detail?: string | ApiValidationDetailItem[];
};
