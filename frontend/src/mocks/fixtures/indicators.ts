import type {
  Candle,
  IndicatorExplanationRequest,
  IndicatorExplanationResponse,
  IndicatorRegistryResponse,
  IndicatorSeriesRequest,
  IndicatorSeriesResponse,
} from "../../api/types";
import { MOCK_AS_OF_UTC, MOCK_DATASET_VERSION } from "./candles";
import { MOCK_EDUCATIONAL_DISCLAIMER } from "./evidence";

export const MOCK_INDICATOR_REGISTRY: IndicatorRegistryResponse = {
  schema_version: "1",
  indicators: [
    {
      id: "ema",
      name: "Exponential Moving Average",
      description: "Server-computed EMA over closed candle closes.",
      parameters: [
        { id: "period", type: "integer", default: 20, min: 1, max: 500 },
      ],
      outputs: [
        {
          id: "value",
          name: "EMA",
          render: "line",
          placement: "overlay",
          unit: "price",
        },
      ],
    },
    {
      id: "rsi",
      name: "Relative Strength Index",
      description: "Server-computed Wilder RSI oscillator (0–100).",
      parameters: [
        { id: "period", type: "integer", default: 14, min: 2, max: 200 },
      ],
      outputs: [
        {
          id: "value",
          name: "RSI",
          render: "line",
          placement: "pane",
          unit: "value",
        },
      ],
    },
    {
      id: "macd",
      name: "MACD",
      description: "Moving Average Convergence Divergence (line, signal, histogram).",
      parameters: [
        { id: "fast", type: "integer", default: 12, min: 2, max: 100 },
        { id: "slow", type: "integer", default: 26, min: 3, max: 200 },
        { id: "signal", type: "integer", default: 9, min: 2, max: 100 },
      ],
      outputs: [
        {
          id: "macd",
          name: "MACD",
          render: "line",
          placement: "pane",
          unit: "value",
        },
        {
          id: "signal",
          name: "Signal",
          render: "line",
          placement: "pane",
          unit: "value",
        },
        {
          id: "histogram",
          name: "Histogram",
          render: "histogram",
          placement: "pane",
          unit: "value",
        },
      ],
    },
    {
      id: "bollinger",
      name: "Bollinger Bands",
      description: "Server-computed upper, middle, and lower volatility bands.",
      parameters: [
        { id: "period", type: "integer", default: 20, min: 2, max: 200 },
        { id: "std", type: "number", default: 2, min: 0.5, max: 5 },
      ],
      outputs: [
        {
          id: "upper",
          name: "Upper",
          render: "line",
          placement: "overlay",
          unit: "price",
        },
        {
          id: "middle",
          name: "Middle",
          render: "line",
          placement: "overlay",
          unit: "price",
        },
        {
          id: "lower",
          name: "Lower",
          render: "line",
          placement: "overlay",
          unit: "price",
        },
      ],
    },
    {
      id: "atr",
      name: "Average True Range",
      description: "Server-computed ATR volatility measure.",
      parameters: [
        { id: "period", type: "integer", default: 14, min: 2, max: 200 },
      ],
      outputs: [
        {
          id: "value",
          name: "ATR",
          render: "line",
          placement: "pane",
          unit: "price",
        },
      ],
    },
    {
      id: "volume",
      name: "Volume",
      description: "Closed-candle base asset volume bars.",
      parameters: [],
      outputs: [
        {
          id: "value",
          name: "Volume",
          render: "histogram",
          placement: "pane",
          unit: "volume",
        },
      ],
    },
  ],
};

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function buildSyntheticIndicatorSeries(
  request: IndicatorSeriesRequest,
  candles: Candle[],
  asOf = MOCK_AS_OF_UTC,
): IndicatorSeriesResponse {
  const series = request.indicators.map((selection) => {
    const period = Number(selection.params.period ?? 20);
    if (selection.id === "ema") {
      return {
        indicator_id: selection.id,
        instance_id: selection.instance_id,
        outputs: [
          {
            output_id: "value",
            points: candles.map((c, idx) => ({
              timestamp: c.timestamp,
              value:
                idx < Math.min(period - 1, 20)
                  ? null
                  : round2(c.close * (1 - 0.002 * (period / 20))),
            })),
          },
        ],
      };
    }

    if (selection.id === "rsi") {
      return {
        indicator_id: selection.id,
        instance_id: selection.instance_id,
        outputs: [
          {
            output_id: "value",
            points: candles.map((c, idx) => ({
              timestamp: c.timestamp,
              value:
                idx < period
                  ? null
                  : round2(50 + Math.sin(idx * 0.25) * 18),
            })),
          },
        ],
      };
    }

    if (selection.id === "macd") {
      return {
        indicator_id: selection.id,
        instance_id: selection.instance_id,
        outputs: [
          {
            output_id: "macd",
            points: candles.map((c, idx) => ({
              timestamp: c.timestamp,
              value: idx < 25 ? null : round2(Math.sin(idx * 0.18) * 120),
            })),
          },
          {
            output_id: "signal",
            points: candles.map((c, idx) => ({
              timestamp: c.timestamp,
              value: idx < 33 ? null : round2(Math.sin((idx - 3) * 0.18) * 105),
            })),
          },
          {
            output_id: "histogram",
            points: candles.map((c, idx) => ({
              timestamp: c.timestamp,
              value:
                idx < 33
                  ? null
                  : round2(
                      Math.sin(idx * 0.18) * 120 -
                        Math.sin((idx - 3) * 0.18) * 105,
                    ),
            })),
          },
        ],
      };
    }

    if (selection.id === "bollinger") {
      const std = Number(selection.params.std ?? 2);
      return {
        indicator_id: selection.id,
        instance_id: selection.instance_id,
        outputs: [
          {
            output_id: "upper",
            points: candles.map((c, idx) => ({
              timestamp: c.timestamp,
              value: idx < period - 1 ? null : round2(c.close * (1 + 0.008 * std)),
            })),
          },
          {
            output_id: "middle",
            points: candles.map((c, idx) => ({
              timestamp: c.timestamp,
              value: idx < period - 1 ? null : round2(c.close),
            })),
          },
          {
            output_id: "lower",
            points: candles.map((c, idx) => ({
              timestamp: c.timestamp,
              value: idx < period - 1 ? null : round2(c.close * (1 - 0.008 * std)),
            })),
          },
        ],
      };
    }

    if (selection.id === "atr") {
      return {
        indicator_id: selection.id,
        instance_id: selection.instance_id,
        outputs: [
          {
            output_id: "value",
            points: candles.map((c, idx) => ({
              timestamp: c.timestamp,
              value: idx < period ? null : round2(c.close * 0.0085),
            })),
          },
        ],
      };
    }

    return {
      indicator_id: selection.id,
      instance_id: selection.instance_id,
      outputs: [
        {
          output_id: "value",
          points: candles.map((c) => ({
            timestamp: c.timestamp,
            value: c.volume,
          })),
        },
      ],
    };
  });

  return {
    symbol: request.symbol,
    timeframe: request.timeframe,
    as_of: asOf,
    dataset_version: MOCK_DATASET_VERSION,
    series,
  };
}

export function buildSyntheticIndicatorExplanation(
  request: IndicatorExplanationRequest,
): IndicatorExplanationResponse {
  return {
    symbol: request.symbol,
    timeframe: request.timeframe,
    as_of: request.as_of ?? MOCK_AS_OF_UTC,
    sections: request.indicators.map((item) => ({
      indicator_id: item.id,
      text: `Mock backend summary for ${item.id} (${item.instance_id}) on ${request.symbol} ${request.timeframe}: reflects closed-candle historical readings only.`,
    })),
    disclaimer: MOCK_EDUCATIONAL_DISCLAIMER,
  };
}
