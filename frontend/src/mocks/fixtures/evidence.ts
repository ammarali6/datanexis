import type {
  AnalogsResponse,
  Candle,
  EvidenceResponse,
  ExplanationResponse,
  Timeframe,
  ZonesResponse,
} from "../../api/types";
import { MOCK_AS_OF_UTC, MOCK_DATASET_VERSION } from "./candles";

export const MOCK_EDUCATIONAL_DISCLAIMER =
  "For educational use only. This dashboard presents historical calculations and is not financial advice.";

export function buildSyntheticZones(
  symbol: string,
  timeframe: Timeframe,
  latest: Candle,
  asOf = MOCK_AS_OF_UTC,
): ZonesResponse {
  const step = latest.close * 0.008;
  return {
    symbol,
    timeframe,
    as_of: asOf,
    zones: [
      {
        type: "support",
        lower: Math.round((latest.close - step * 2.2) * 100) / 100,
        upper: Math.round((latest.close - step * 1.5) * 100) / 100,
        touch_count: 3,
        last_touch_time: latest.timestamp,
      },
      {
        type: "resistance",
        lower: Math.round((latest.close + step * 1.4) * 100) / 100,
        upper: Math.round((latest.close + step * 2.1) * 100) / 100,
        touch_count: 2,
        last_touch_time: latest.timestamp,
      },
    ],
  };
}

export function buildSyntheticAnalogs(
  symbol: string,
  timeframe: Timeframe,
  asOf = MOCK_AS_OF_UTC,
): AnalogsResponse {
  const parsedAsOf = Date.parse(asOf);
  const baseMs = Number.isNaN(parsedAsOf)
    ? Date.parse(MOCK_AS_OF_UTC)
    : parsedAsOf;
  const hourMs = 3600 * 1000;
  const dayMs = 24 * hourMs;
  const offsetHours = [
    45 * 24 + 10,
    92 * 24 + 5,
    148 * 24 + 13,
    210 * 24 + 2,
    285 * 24 + 17,
  ];
  const nearest = offsetHours.map((hrs) => {
    const snapped = Math.floor((baseMs - hrs * hourMs) / hourMs) * hourMs;
    return new Date(Math.min(snapped, baseMs - dayMs)).toISOString();
  });
  return {
    symbol,
    timeframe,
    as_of: asOf,
    summary: {
      n: 42,
      up_share: 0.5714,
      ci_low: 0.422,
      ci_high: 0.709,
      median_forward_return: 0.0048,
      status: "sufficient",
      nearest_analog_timestamps: nearest,
    },
    analogs: nearest.map((ts, index) => ({
      timestamp: ts,
      distance: Math.round((0.84 + index * 0.11) * 1000) / 1000,
      forward_return: index % 2 === 0 ? 0.0092 : -0.0031,
      outcome: index % 2 === 0 ? "up" : "down",
      is_up: index % 2 === 0,
    })),
  };
}

export function buildSyntheticEvidence(
  symbol: string,
  timeframe: Timeframe,
  latest: Candle,
  asOf = MOCK_AS_OF_UTC,
): EvidenceResponse {
  const zones = buildSyntheticZones(symbol, timeframe, latest, asOf).zones;
  const analogs = buildSyntheticAnalogs(symbol, timeframe, asOf).summary;
  const atr = Math.round(latest.close * 0.0085 * 100) / 100;

  return {
    schema_version: "1",
    symbol,
    timeframe,
    as_of: asOf,
    generated_at: asOf,
    source: "mock-fixture-binance-spot",
    dataset_version: MOCK_DATASET_VERSION,
    latest_candle: latest,
    indicators: {
      ema_20: Math.round(latest.close * 0.996 * 100) / 100,
      ema_50: Math.round(latest.close * 0.991 * 100) / 100,
      rsi_14: 56.4,
      atr_14: atr,
      bollinger_upper: Math.round((latest.close + atr * 2.1) * 100) / 100,
      bollinger_middle: Math.round(latest.close * 0.996 * 100) / 100,
      bollinger_lower: Math.round((latest.close - atr * 2.1) * 100) / 100,
      percent_b: 0.62,
      bandwidth: 0.036,
    },
    structure: {
      trend_state: "uptrend",
      last_high_structure: "HH",
      last_low_structure: "HL",
      bullish_bos: true,
      bearish_bos: false,
      last_confirmed_pivot_high: {
        price: Math.round((latest.high + atr * 0.9) * 100) / 100,
        time: latest.timestamp,
      },
      last_confirmed_pivot_low: {
        price: Math.round((latest.low - atr * 1.1) * 100) / 100,
        time: latest.timestamp,
      },
    },
    levels: {
      previous_week_high: Math.round((latest.close + atr * 2.8) * 100) / 100,
      previous_week_low: Math.round((latest.close - atr * 3.1) * 100) / 100,
      previous_week_close: Math.round((latest.close - atr * 0.7) * 100) / 100,
      close_to_previous_week_high_atr: -2.8,
      close_to_previous_week_low_atr: 3.1,
      close_to_previous_week_close_atr: 0.7,
    },
    imbalance: {
      bullish_fvg: {
        lower: Math.round((latest.close - atr * 1.4) * 100) / 100,
        upper: Math.round((latest.close - atr * 0.9) * 100) / 100,
        status: "unmitigated",
        time: latest.timestamp,
      },
    },
    liquidity: {
      equal_highs: false,
      equal_highs_level: null,
      equal_highs_pivot_count: 1,
      equal_lows: true,
      equal_lows_level: Math.round((latest.low - atr * 1.3) * 100) / 100,
      equal_lows_pivot_count: 2,
    },
    zones,
    analogs,
    data_quality: {
      is_warmup: false,
      gap_in_lookback: false,
    },
    models: null,
    disclaimer: MOCK_EDUCATIONAL_DISCLAIMER,
  };
}

export function buildSyntheticExplain(
  symbol: string,
  timeframe: Timeframe,
  evidence: EvidenceResponse,
): ExplanationResponse {
  return {
    schema_version: "1",
    symbol,
    timeframe,
    as_of: evidence.as_of,
    used_fallback: false,
    disclaimer: MOCK_EDUCATIONAL_DISCLAIMER,
    sections: [
      {
        title: "Market structure summary",
        text: `${symbol} (${timeframe}) at ${evidence.as_of} shows ${evidence.structure.trend_state} structure with last swing high ${evidence.structure.last_high_structure ?? "n/a"} and swing low ${evidence.structure.last_low_structure ?? "n/a"}.`,
      },
      {
        title: "Historical analogs context",
        text: `Out of ${evidence.analogs.n} historical analogs, the directional up-share is ${((evidence.analogs.up_share ?? 0) * 100).toFixed(1)}% (95% Wilson CI ${((evidence.analogs.ci_low ?? 0) * 100).toFixed(1)}%–${((evidence.analogs.ci_high ?? 0) * 100).toFixed(1)}%).`,
      },
    ],
    glossary: {
      HH: "Higher High: a confirmed pivot high above the prior confirmed pivot high.",
      HL: "Higher Low: a confirmed pivot low above the prior confirmed pivot low.",
      "Wilson CI":
        "A binomial confidence interval around historical analog directional share.",
    },
  };
}
