export type AuthTokens = {
  access_token: string;
  refresh_token: string;
  token_type: "bearer";
  expires_in: number;
};

export type Candle = {
  timestamp: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type FeatureRow = {
  timestamp: string;
  ema_20: number | null;
  ema_50: number | null;
  [key: string]: string | number | boolean | null;
};

export type Evidence = {
  symbol: string;
  timeframe: string;
  as_of: string;
  dataset_version: string;
  latest_candle: Candle;
  structure: {
    trend_state: string;
    last_high_structure: string | null;
    last_low_structure: string | null;
    bullish_bos: boolean;
    bearish_bos: boolean;
  };
  analogs: {
    n: number;
    up_share: number | null;
    ci_low: number | null;
    ci_high: number | null;
    status: string;
  };
  zones: Array<{ type: string; lower: number; upper: number }>;
  data_quality: { is_warmup: boolean; gap_in_lookback: boolean };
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
  symbol: string;
  dataset_version: string;
  models: Record<
    string,
    {
      metrics: Record<string, number | null>;
      bootstrap_95_percent_intervals: Record<
        string,
        { low: number | null; high: number | null }
      >;
    }
  >;
};

export type Explanation = {
  sections: Array<{ title: string; text: string }>;
  glossary: Record<string, string>;
  used_fallback: boolean;
};

export type AccountDataItem<T = Record<string, unknown>> = {
  item_id: string;
  data: T;
};

export type Drawing = {
  id: string;
  type: "horizontal" | "vertical";
  value: number;
  color: string;
  visible: boolean;
  locked: boolean;
};

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  token?: string,
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
  });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: string };
      if (body.detail) message = `${body.detail} (${response.status})`;
    } catch {
      message = `${message}: ${response.statusText}`;
    }
    throw new Error(message);
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}

export function queryString(values: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value) query.set(key, value);
  }
  const encoded = query.toString();
  return encoded ? `?${encoded}` : "";
}
