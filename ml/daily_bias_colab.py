"""Colab-only daily-bias experiment; importing this module does not train."""

import argparse
import hashlib
import json
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import balanced_accuracy_score, brier_score_loss, log_loss
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler


CONTINUOUS_FEATURES = [
    "prior_return_1d",
    "prior_return_3d",
    "prior_return_7d",
    "prior_volatility_14d_pct",
    "prior_day_range_pct",
]
CATEGORICAL_FEATURES = [
    "prior_day_direction",
    "weekday_number",
    "month_number",
]
FEATURE_COLUMNS = CONTINUOUS_FEATURES + CATEGORICAL_FEATURES
TARGET_COLUMN = "target_bullish"
BOOTSTRAP_REPLICATES = 1000
PAIRED_BOOTSTRAP_REPLICATES = 2000
BOOTSTRAP_BLOCK_LENGTH = 7
RANDOM_SEED = 42
MIN_EVALUATION_SAMPLES = 30
ECE_MAX_FOR_RETENTION = 0.10


def validation_calibration_split(validation: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Use the early half of validation for Platt calibration and late half for evaluation."""
    if validation.empty or "day" not in validation:
        raise ValueError("Validation rows must include at least one day.")
    ordered = validation.sort_values("day").copy()
    days = sorted(pd.to_datetime(ordered["day"]).dt.normalize().unique())
    if len(days) < 60:
        raise ValueError("Need at least 60 validation days for separate calibration/evaluation periods.")
    evaluation_start = days[len(days) // 2]
    calibration = ordered.loc[pd.to_datetime(ordered["day"]).lt(evaluation_start)]
    evaluation = ordered.loc[pd.to_datetime(ordered["day"]).ge(evaluation_start)]
    if calibration.empty or len(evaluation) < MIN_EVALUATION_SAMPLES:
        raise ValueError("Calibration/evaluation split is too small to report reliably.")
    return calibration.reset_index(drop=True), evaluation.reset_index(drop=True)


def expected_calibration_error(labels: np.ndarray, probabilities: np.ndarray, bins: int = 10) -> float:
    labels = np.asarray(labels, dtype="int8")
    probabilities = np.asarray(probabilities, dtype="float64")
    if labels.shape != probabilities.shape or not len(labels):
        raise ValueError("Labels and probabilities must have the same nonzero length.")
    indices = np.minimum((probabilities * bins).astype("int64"), bins - 1)
    error = 0.0
    for bin_index in range(bins):
        selected = indices == bin_index
        if selected.any():
            error += float(selected.mean()) * abs(
                float(probabilities[selected].mean()) - float(labels[selected].mean())
            )
    return float(error)


def score_probabilities(labels: np.ndarray, probabilities: np.ndarray) -> dict[str, float]:
    labels = np.asarray(labels, dtype="int8")
    probabilities = np.clip(np.asarray(probabilities, dtype="float64"), 1e-7, 1 - 1e-7)
    return {
        "balanced_accuracy": float(
            balanced_accuracy_score(labels, probabilities >= 0.5)
        ),
        "brier_score": float(brier_score_loss(labels, probabilities)),
        "log_loss": float(log_loss(labels, probabilities, labels=[0, 1])),
        "expected_calibration_error": expected_calibration_error(labels, probabilities),
    }


def moving_block_bootstrap_indices(
    sample_count: int,
    *,
    seed: int,
    replicates: int,
    block_length: int = BOOTSTRAP_BLOCK_LENGTH,
) -> np.ndarray:
    if sample_count < block_length or block_length < 1 or replicates < 1:
        raise ValueError("Bootstrap needs a positive block and enough ordered observations.")
    generator = np.random.default_rng(seed)
    blocks_per_sample = int(np.ceil(sample_count / block_length))
    starts = generator.integers(
        0,
        sample_count - block_length + 1,
        size=(replicates, blocks_per_sample),
    )
    offsets = np.arange(block_length)
    indices = (starts[:, :, None] + offsets[None, None, :]).reshape(replicates, -1)
    return indices[:, :sample_count]


def bootstrap_score_intervals(
    labels: np.ndarray,
    probabilities: np.ndarray,
    *,
    seed: int = RANDOM_SEED,
    replicates: int = BOOTSTRAP_REPLICATES,
) -> dict[str, dict[str, float]]:
    labels = np.asarray(labels, dtype="int8")
    probabilities = np.asarray(probabilities, dtype="float64")
    if len(labels) < MIN_EVALUATION_SAMPLES:
        raise ValueError("Bootstrap metrics require at least 30 evaluation cases.")
    indices_by_replicate = moving_block_bootstrap_indices(
        len(labels), seed=seed, replicates=replicates
    )
    values: dict[str, list[float]] = {
        name: [] for name in ("balanced_accuracy", "brier_score", "log_loss", "expected_calibration_error")
    }
    for _ in range(replicates):
        indices = indices_by_replicate[_]
        for name, value in score_probabilities(labels[indices], probabilities[indices]).items():
            values[name].append(value)
    return {
        name: {
            "low": float(np.percentile(samples, 2.5)),
            "high": float(np.percentile(samples, 97.5)),
        }
        for name, samples in values.items()
    }


def paired_brier_difference_interval(
    labels: np.ndarray,
    model_probabilities: np.ndarray,
    baseline_probabilities: np.ndarray,
    *,
    seed: int = RANDOM_SEED,
    replicates: int = PAIRED_BOOTSTRAP_REPLICATES,
) -> dict[str, float]:
    """Return a paired bootstrap interval for model Brier minus baseline Brier."""
    labels = np.asarray(labels, dtype="float64")
    model_probabilities = np.asarray(model_probabilities, dtype="float64")
    baseline_probabilities = np.asarray(baseline_probabilities, dtype="float64")
    if not (len(labels) == len(model_probabilities) == len(baseline_probabilities)):
        raise ValueError("Paired Brier inputs must have the same number of rows.")
    if len(labels) < MIN_EVALUATION_SAMPLES:
        raise ValueError("Paired bootstrap requires at least 30 evaluation cases.")
    paired_difference = (model_probabilities - labels) ** 2 - (baseline_probabilities - labels) ** 2
    indices = moving_block_bootstrap_indices(
        len(labels), seed=seed, replicates=replicates
    )
    sample_means = paired_difference[indices].mean(axis=1)
    low, high = np.percentile(sample_means, [2.5, 97.5])
    return {"low": float(low), "high": float(high)}


def _baseline_probabilities(
    train: pd.DataFrame,
    evaluation: pd.DataFrame,
) -> dict[str, np.ndarray]:
    train_labels = train[TARGET_COLUMN].to_numpy(dtype="int8")
    training_rate = float(train_labels.mean())
    base_rate = np.full(len(evaluation), training_rate, dtype="float64")

    persistence_rates: dict[int, float] = {}
    train_direction = train["prior_day_direction"].astype("int8")
    for direction in (0, 1):
        labels = train.loc[train_direction.eq(direction), TARGET_COLUMN].to_numpy(dtype="int8")
        persistence_rates[direction] = float((labels.sum() + 1) / (len(labels) + 2))
    eval_direction = evaluation["prior_day_direction"].astype("int8").to_numpy()
    persistence = np.asarray([persistence_rates[int(value)] for value in eval_direction])
    return {"training_base_rate": base_rate, "previous_day_persistence": persistence}


def validate_export(csv_path: Path, metadata_path: Path) -> tuple[pd.DataFrame, dict[str, Any]]:
    csv_path = Path(csv_path)
    metadata_path = Path(metadata_path)
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    digest = hashlib.sha256(csv_path.read_bytes()).hexdigest()
    if digest != metadata.get("csv_sha256"):
        raise ValueError("CSV SHA-256 does not match its export metadata.")
    frame = pd.read_csv(csv_path)
    required = {
        "symbol",
        "day",
        "split",
        *FEATURE_COLUMNS,
        TARGET_COLUMN,
        "dataset_version",
    }
    missing = sorted(required - set(frame.columns))
    if missing:
        raise ValueError(f"The CSV is missing required columns: {missing}")
    if frame.empty or not set(frame["split"]).issubset({"train", "validation"}):
        raise ValueError("CSV must contain train and validation rows only.")
    if frame["dataset_version"].nunique() != 1 or frame["dataset_version"].iloc[0] != metadata.get("dataset_version"):
        raise ValueError("CSV dataset version does not match metadata.")
    dates = pd.to_datetime(frame["day"], errors="raise").dt.date
    validation_end = pd.Timestamp(metadata["validation_end_inclusive"]).date()
    locked_start = pd.Timestamp(metadata["locked_test_start"]).date()
    if dates.max() > validation_end or dates.max() >= locked_start:
        raise ValueError("Export includes a date beyond the validation period.")
    if frame[FEATURE_COLUMNS + [TARGET_COLUMN]].isna().any().any():
        raise ValueError("Exported model features and labels must not contain missing values.")
    if not frame[TARGET_COLUMN].isin([0, 1]).all():
        raise ValueError("Daily labels must be binary 0/1.")
    return frame, metadata


def require_colab_runtime() -> None:
    try:
        import google.colab  # type: ignore[import-not-found]  # noqa: F401
    except ImportError as exc:
        raise RuntimeError("The daily-bias training runner is restricted to Google Colab.") from exc


def train_and_evaluate(
    frame: pd.DataFrame,
    metadata: dict[str, Any],
    output_dir: Path,
    *,
    owner_approved: bool = False,
) -> dict[str, Any]:
    """Run the predeclared CPU logistic experiment only in approved Colab."""
    if not owner_approved:
        raise RuntimeError("Training is gated until this specific job is approved.")
    require_colab_runtime()
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=False)
    run_id = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "-" + uuid.uuid4().hex[:8]
    results: dict[str, Any] = {
        "schema_version": "daily-bias-colab-result-v1",
        "run_id": run_id,
        "dataset_version": metadata["dataset_version"],
        "project_commit": metadata.get("project_commit"),
        "csv_sha256": metadata["csv_sha256"],
        "configuration": {
            "model": "standardized logistic regression with validation Platt calibration",
            "random_seed": RANDOM_SEED,
            "calibration_split": "first half of validation by date",
            "evaluation_split": "second half of validation by date",
            "bootstrap_replicates": BOOTSTRAP_REPLICATES,
            "paired_brier_bootstrap_replicates": PAIRED_BOOTSTRAP_REPLICATES,
            "bootstrap_method": "7-observation moving-block bootstrap",
            "retention_rule": (
                "retain only if paired 95% bootstrap upper bound for Brier(model-baseline) "
                "is below 0 against both baselines and evaluation ECE is at most 0.10"
            ),
        },
        "symbols": {},
    }
    retained_models: dict[str, Any] = {}

    for symbol in sorted(frame["symbol"].unique()):
        symbol_frame = frame.loc[frame["symbol"].eq(symbol)].copy()
        train = symbol_frame.loc[symbol_frame["split"].eq("train")].copy()
        validation = symbol_frame.loc[symbol_frame["split"].eq("validation")].copy()
        if train.empty or train[TARGET_COLUMN].nunique() < 2:
            raise ValueError(f"Training data for {symbol} must contain both daily labels.")
        calibration, evaluation = validation_calibration_split(validation)
        if calibration[TARGET_COLUMN].nunique() < 2 or evaluation[TARGET_COLUMN].nunique() < 2:
            raise ValueError(f"Calibration and evaluation data for {symbol} must contain both labels.")

        preprocessor = ColumnTransformer(
            [
                ("numeric", StandardScaler(), CONTINUOUS_FEATURES),
                ("categorical", OneHotEncoder(handle_unknown="ignore"), CATEGORICAL_FEATURES),
            ]
        )
        pipeline = Pipeline(
            [
                ("preprocessor", preprocessor),
                (
                    "classifier",
                    LogisticRegression(
                        C=1.0,
                        max_iter=2000,
                        random_state=RANDOM_SEED,
                        solver="lbfgs",
                    ),
                ),
            ]
        )
        pipeline.fit(train[FEATURE_COLUMNS], train[TARGET_COLUMN].astype("int8"))
        calibration_scores = pipeline.decision_function(calibration[FEATURE_COLUMNS]).reshape(-1, 1)
        calibrator = LogisticRegression(C=1e6, max_iter=2000, random_state=RANDOM_SEED)
        calibrator.fit(calibration_scores, calibration[TARGET_COLUMN].astype("int8"))

        evaluation_labels = evaluation[TARGET_COLUMN].to_numpy(dtype="int8")
        evaluation_scores = pipeline.decision_function(evaluation[FEATURE_COLUMNS]).reshape(-1, 1)
        model_probabilities = calibrator.predict_proba(evaluation_scores)[:, 1]
        baseline_probabilities = _baseline_probabilities(train, evaluation)
        model_metrics = score_probabilities(evaluation_labels, model_probabilities)
        model_intervals = bootstrap_score_intervals(
            evaluation_labels, model_probabilities, seed=RANDOM_SEED
        )
        baseline_results: dict[str, Any] = {}
        comparisons: dict[str, Any] = {}
        for offset, (name, probabilities) in enumerate(baseline_probabilities.items(), start=1):
            baseline_results[name] = {
                "metrics": score_probabilities(evaluation_labels, probabilities),
                "bootstrap_95": bootstrap_score_intervals(
                    evaluation_labels, probabilities, seed=RANDOM_SEED + offset
                ),
            }
            comparisons[name] = paired_brier_difference_interval(
                evaluation_labels,
                model_probabilities,
                probabilities,
                seed=RANDOM_SEED + offset,
            )
        retained = (
            all(interval["high"] < 0 for interval in comparisons.values())
            and model_metrics["expected_calibration_error"] <= ECE_MAX_FOR_RETENTION
        )
        symbol_result = {
            "train_n": len(train),
            "calibration_n": len(calibration),
            "evaluation_n": len(evaluation),
            "train_start": str(train["day"].min()),
            "train_end": str(train["day"].max()),
            "calibration_start": str(calibration["day"].min()),
            "calibration_end": str(calibration["day"].max()),
            "evaluation_start": str(evaluation["day"].min()),
            "evaluation_end": str(evaluation["day"].max()),
            "logistic_regression": {
                "metrics": model_metrics,
                "bootstrap_95": model_intervals,
            },
            "baselines": baseline_results,
            "paired_brier_difference_model_minus_baseline_95": comparisons,
            "retained": retained,
        }
        results["symbols"][symbol] = symbol_result
        if retained:
            retained_models[symbol] = {
                "pipeline": pipeline,
                "calibrator": calibrator,
                "feature_columns": FEATURE_COLUMNS,
                "dataset_version": metadata["dataset_version"],
                "csv_sha256": metadata["csv_sha256"],
                "evaluation_start": str(evaluation["day"].min()),
                "evaluation_end": str(evaluation["day"].max()),
            }

    results_path = output_dir / f"daily_bias_{run_id}.json"
    results_path.write_text(json.dumps(results, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    if retained_models:
        joblib.dump(retained_models, output_dir / f"daily_bias_models_{run_id}.joblib")
    return results


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the approved daily-bias CPU experiment in Colab.")
    parser.add_argument("--data", required=True, type=Path)
    parser.add_argument("--metadata", required=True, type=Path)
    parser.add_argument("--output-dir", required=True, type=Path)
    parser.add_argument("--owner-approved", action="store_true")
    arguments = parser.parse_args()
    require_colab_runtime()
    if not arguments.owner_approved:
        raise SystemExit("Training is gated. Obtain explicit approval before adding --owner-approved.")
    frame, metadata = validate_export(arguments.data, arguments.metadata)
    results = train_and_evaluate(
        frame,
        metadata,
        arguments.output_dir,
        owner_approved=True,
    )
    for symbol, result in results["symbols"].items():
        print(
            f"{symbol}: evaluation N={result['evaluation_n']}, "
            f"retained={result['retained']}"
        )
    print(f"Private output directory: {arguments.output_dir.resolve()}")


if __name__ == "__main__":
    main()
