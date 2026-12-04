import type { ModelPrediction, ModelValidation } from "../../api/types";
import { MOCK_AS_OF_UTC, MOCK_DATASET_VERSION } from "./candles";
import { MOCK_EDUCATIONAL_DISCLAIMER } from "./evidence";

export function buildSyntheticPrediction(
  symbol: string,
  family = "gru_ensemble",
  asOf = MOCK_AS_OF_UTC,
): ModelPrediction {
  return {
    symbol,
    timeframe: "1h",
    as_of: asOf,
    label_horizon_candles: 4,
    model_family: family,
    model_version: "mock-v1.0.0",
    dataset_version: MOCK_DATASET_VERSION,
    probability_up: symbol.startsWith("ETH") ? 0.542 : 0.584,
    calibration_note:
      "Uncalibrated research estimate over validation-trained features (mock fixture).",
    feature_driver_evidence: [
      { feature: "log_return_4", impact: 0.142, scale: "standardized" },
      { feature: "rsi_14", impact: 0.089, scale: "standardized" },
      { feature: "atr_14_ratio", impact: -0.054, scale: "standardized" },
      { feature: "volume_ratio_24", impact: 0.041, scale: "standardized" },
    ],
    disclaimer: MOCK_EDUCATIONAL_DISCLAIMER,
  };
}

export function buildSyntheticValidation(symbol: string): ModelValidation {
  return {
    schema_version: "1",
    symbol,
    timeframe: "1h",
    label_horizon_candles: 4,
    dataset_version: MOCK_DATASET_VERSION,
    train_rows: 30648,
    validation_rows: 8760,
    train_start: "2021-01-01T00:00:00Z",
    train_end: "2024-06-30T23:00:00Z",
    validation_start: "2024-07-01T00:00:00Z",
    validation_end: "2025-06-30T23:00:00Z",
    models: {
      logistic_regression: {
        metrics: { roc_auc: 0.541, accuracy: 0.531, brier_score: 0.248 },
        bootstrap_95_percent_intervals: {
          roc_auc: { low: 0.526, high: 0.556 },
          accuracy: { low: 0.519, high: 0.543 },
        },
        seed_metrics_mean_std: null,
      },
      lightgbm: {
        metrics: { roc_auc: 0.558, accuracy: 0.542, brier_score: 0.245 },
        bootstrap_95_percent_intervals: {
          roc_auc: { low: 0.543, high: 0.573 },
          accuracy: { low: 0.531, high: 0.553 },
        },
        seed_metrics_mean_std: null,
      },
      gru_ensemble: {
        metrics: { roc_auc: 0.569, accuracy: 0.549, brier_score: 0.243 },
        bootstrap_95_percent_intervals: {
          roc_auc: { low: 0.554, high: 0.584 },
          accuracy: { low: 0.537, high: 0.561 },
        },
        seed_metrics_mean_std: {
          roc_auc: { mean: 0.569, std: 0.004 },
          accuracy: { mean: 0.549, std: 0.005 },
        },
      },
    },
  };
}
