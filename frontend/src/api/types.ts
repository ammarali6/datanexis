export type Timeframe = "5m" | "15m" | "1h" | "4h" | "1d";
export type UserRole = "admin" | "user";

export type AuthTokens = {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
};

export type UserResponse = {
  id: number;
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
  | "reading_history";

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
