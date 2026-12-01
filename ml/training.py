import hashlib
import json
import os
import socket
import subprocess
import sys
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    balanced_accuracy_score,
    brier_score_loss,
    f1_score,
    log_loss,
    roc_auc_score,
)
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from app.core.config import Settings, get_settings
from ml.features import ML_FEATURE_COLUMNS
from ml.training_data import build_train_validation_datasets, load_training_features


PROJECT_ROOT = Path(__file__).resolve().parents[1]
LIGHTGBM_PARAMETERS = {
    "objective": "binary",
    "n_estimators": 300,
    "learning_rate": 0.05,
    "num_leaves": 15,
    "max_depth": -1,
    "subsample": 0.9,
    "colsample_bytree": 0.9,
    "reg_lambda": 1.0,
    "random_state": 42,
    "n_jobs": -1,
    "deterministic": True,
    "force_col_wise": True,
    "verbosity": -1,
}
DEFAULT_LAB_HOSTNAME = "PC-13"


def require_lab_host() -> None:
    expected_hostname = os.environ.get(
        "DATANEXIS_LAB_HOSTNAME",
        DEFAULT_LAB_HOSTNAME,
    ).strip()
    actual_hostname = socket.gethostname()
    if not expected_hostname:
        raise RuntimeError(
            "DATANEXIS_LAB_HOSTNAME must name the lab computer before training."
        )
    if actual_hostname.casefold() != expected_hostname.casefold():
        raise RuntimeError(
            "Training is restricted to the lab computer. "
            f"Expected hostname {expected_hostname!r}, "
            f"but this computer is {actual_hostname!r}."
        )


def _probabilities(values: np.ndarray) -> np.ndarray:
    return np.clip(np.asarray(values, dtype="float64"), 1e-7, 1 - 1e-7)


def binary_metrics(labels: np.ndarray, probabilities: np.ndarray) -> dict[str, float | None]:
    labels = np.asarray(labels, dtype="int64")
    probabilities = _probabilities(probabilities)
    if len(labels) != len(probabilities) or not len(labels):
        raise ValueError("Labels and probabilities must have the same nonzero length.")
    predicted = probabilities >= 0.5
    has_both_classes = np.unique(labels).size == 2
    balanced_accuracy = (
        float(
            balanced_accuracy_score(
                labels,
                predicted.astype("int64"),
            )
        )
        if has_both_classes
        else None
    )
    auc = (
        float(roc_auc_score(labels, probabilities))
        if has_both_classes
        else None
    )
    return {
        "balanced_accuracy": balanced_accuracy,
        "roc_auc": auc,
        "log_loss": float(log_loss(labels, probabilities, labels=[0, 1])),
        "brier_score": float(brier_score_loss(labels, probabilities)),
        "f1": float(f1_score(labels, predicted, zero_division=0)),
        "expected_calibration_error": _expected_calibration_error(
            labels,
            probabilities,
        ),
    }


def _expected_calibration_error(
    labels: np.ndarray,
    probabilities: np.ndarray,
    bins: int = 10,
) -> float:
    bin_indices = np.minimum((probabilities * bins).astype("int64"), bins - 1)
    error = 0.0
    for bin_index in range(bins):
        selected = bin_indices == bin_index
        if selected.any():
            confidence = float(probabilities[selected].mean())
            frequency = float(labels[selected].mean())
            error += float(selected.mean()) * abs(confidence - frequency)
    return error


def bootstrap_metric_intervals(
    labels: np.ndarray,
    probabilities: np.ndarray,
    seed: int,
    replicates: int = 1000,
) -> dict[str, dict[str, float | None]]:
    labels = np.asarray(labels, dtype="int64")
    probabilities = _probabilities(probabilities)
    if replicates <= 0:
        raise ValueError("Bootstrap replicate count must be positive.")
    generator = np.random.default_rng(seed)
    samples: dict[str, list[float]] = {}
    for _ in range(replicates):
        indices = generator.integers(0, len(labels), size=len(labels))
        metrics = binary_metrics(labels[indices], probabilities[indices])
        for name, value in metrics.items():
            if value is not None:
                samples.setdefault(name, []).append(value)
    intervals: dict[str, dict[str, float | None]] = {}
    for name in (
        "balanced_accuracy",
        "roc_auc",
        "log_loss",
        "brier_score",
        "f1",
        "expected_calibration_error",
    ):
        values = samples.get(name, [])
        if values:
            low, high = np.percentile(values, [2.5, 97.5])
            intervals[name] = {"low": float(low), "high": float(high)}
        else:
            intervals[name] = {"low": None, "high": None}
    return intervals


def base_rate_probabilities(
    train_labels: np.ndarray,
    prediction_count: int,
) -> np.ndarray:
    train_labels = np.asarray(train_labels, dtype="int64")
    if not len(train_labels) or prediction_count <= 0:
        raise ValueError("Base-rate training and prediction sets must be nonempty.")
    return np.full(prediction_count, float(train_labels.mean()), dtype="float64")


def persistence_probabilities(
    train_features: pd.DataFrame,
    train_labels: np.ndarray,
    prediction_features: pd.DataFrame,
) -> np.ndarray:
    train_labels = np.asarray(train_labels, dtype="int64")
    if not len(train_labels) or prediction_features.empty:
        raise ValueError("Persistence training and prediction sets must be nonempty.")
    train_direction = (
        pd.to_numeric(train_features["log_return_4"], errors="coerce")
        .fillna(0)
        .ge(0)
        .to_numpy(dtype="int8")
    )
    prediction_direction = (
        pd.to_numeric(prediction_features["log_return_4"], errors="coerce")
        .fillna(0)
        .ge(0)
        .to_numpy(dtype="int8")
    )
    rates: dict[int, float] = {}
    for direction in (0, 1):
        group = train_labels[train_direction == direction]
        rates[direction] = float((group.sum() + 1) / (len(group) + 2))
    return _probabilities(
        np.asarray(
            [rates[int(direction)] for direction in prediction_direction],
            dtype="float64",
        )
    )


def _dataset_version(settings: Settings) -> str:
    manifest_path = settings.paths.cleaned / "manifest.json"
    with manifest_path.open(encoding="utf-8") as manifest_file:
        manifest = json.load(manifest_file)
    version = manifest.get("dataset_version")
    if not isinstance(version, str) or not version:
        raise ValueError(f"Dataset manifest has no version: {manifest_path}")
    return version


def _settings_hash() -> str:
    settings_path = PROJECT_ROOT / "config" / "settings.yaml"
    return hashlib.sha256(settings_path.read_bytes()).hexdigest()


def _git_commit() -> str:
    return subprocess.check_output(
        ["git", "rev-parse", "HEAD"],
        cwd=PROJECT_ROOT,
        text=True,
    ).strip()


def _validation_predictions(
    all_features: pd.DataFrame,
    train: pd.DataFrame,
    validation: pd.DataFrame,
    settings: Settings,
    include_gru: bool,
) -> tuple[dict[str, np.ndarray], dict[str, Any], dict[str, Any]]:
    feature_columns = list(ML_FEATURE_COLUMNS)
    train_features = train.loc[:, feature_columns].astype("float64")
    validation_features = validation.loc[:, feature_columns].astype("float64")
    train_labels = train["y"].to_numpy(dtype="int64")
    validation_labels = validation["y"].to_numpy(dtype="int64")
    if np.unique(train_labels).size != 2:
        raise ValueError("Training split must contain both label classes.")
    try:
        import lightgbm
    except ImportError as error:
        raise RuntimeError(
            "LightGBM is not installed. Install ml/requirements-training.txt "
            "before running the training command."
        ) from error

    predictions: dict[str, np.ndarray] = {
        "base_rate": base_rate_probabilities(
            train_labels,
            len(validation),
        ),
        "persistence": persistence_probabilities(
            train_features,
            train_labels,
            validation_features,
        ),
    }
    models: dict[str, Any] = {}
    parameters: dict[str, Any] = {
        "base_rate": {"probability": float(train_labels.mean())},
        "persistence": {
            "direction_feature": "log_return_4",
            "smoothing": "Laplace (add-one)",
        },
    }

    logistic = make_pipeline(
        StandardScaler(),
        LogisticRegression(
            max_iter=1000,
            random_state=settings.random_seed,
        ),
    )
    logistic.fit(train_features, train_labels)
    predictions["logistic_regression"] = logistic.predict_proba(
        validation_features
    )[:, 1]
    models["logistic_regression"] = logistic
    parameters["logistic_regression"] = {
        "max_iter": 1000,
        "random_state": settings.random_seed,
        "scaler": "StandardScaler fitted on training split only",
    }

    lightgbm_model = lightgbm.LGBMClassifier(
        **{
            **LIGHTGBM_PARAMETERS,
            "random_state": settings.random_seed,
        }
    )
    lightgbm_model.fit(train_features, train_labels)
    predictions["lightgbm"] = lightgbm_model.predict_proba(validation_features)[:, 1]
    models["lightgbm"] = lightgbm_model
    parameters["lightgbm"] = {
        **LIGHTGBM_PARAMETERS,
        "random_state": settings.random_seed,
        "library_version": lightgbm.__version__,
    }

    if include_gru:
        from ml.gru import train_gru

        seeds = list(range(settings.random_seed, settings.random_seed + 5))
        seed_models: dict[int, Any] = {}
        seed_parameters: dict[str, dict[str, Any]] = {}
        seed_probabilities: list[np.ndarray] = []
        for seed in seeds:
            probabilities, model, model_parameters = train_gru(
                all_features=all_features,
                train_rows=train,
                validation_rows=validation,
                settings=settings,
                seed=seed,
            )
            predictions[f"gru_seed_{seed}"] = probabilities
            seed_models[seed] = model
            seed_parameters[str(seed)] = model_parameters
            seed_probabilities.append(probabilities)
        predictions["gru"] = np.mean(seed_probabilities, axis=0)
        models["gru"] = seed_models
        parameters["gru"] = {
            "seeds": seeds,
            "per_seed": seed_parameters,
        }

    return predictions, models, parameters


def train_validation_suite(
    symbol: str,
    settings: Settings | None = None,
    include_gru: bool = False,
    bootstrap_replicates: int = 1000,
    overwrite: bool = False,
) -> dict[str, Any]:
    require_lab_host()
    settings = settings or get_settings()
    if symbol not in settings.symbols:
        raise ValueError(f"Unknown symbol: {symbol}")
    model_directory = PROJECT_ROOT / "ml" / "results" / "models"
    symbol_slug = symbol.replace("/", "")
    result_path = PROJECT_ROOT / "ml" / "results" / (
        f"validation_scores_{symbol_slug}.json"
    )
    expected_models = [
        model_directory / f"{symbol_slug}_logistic_regression.joblib",
        model_directory / f"{symbol_slug}_lightgbm.joblib",
    ]
    if include_gru:
        expected_models.extend(
            model_directory / f"{symbol_slug}_gru_seed_{seed}.pt"
            for seed in range(settings.random_seed, settings.random_seed + 5)
        )
    existing_outputs = [
        path for path in [result_path, *expected_models] if path.exists()
    ]
    if existing_outputs and not overwrite:
        raise FileExistsError(
            "Refusing to overwrite existing model output(s): "
            + ", ".join(str(path) for path in existing_outputs)
        )
    if include_gru:
        from ml.gru import require_cuda

        require_cuda()

    features = load_training_features(symbol, settings)
    train, validation = build_train_validation_datasets(features, settings)
    predictions, models, parameters = _validation_predictions(
        features,
        train,
        validation,
        settings,
        include_gru,
    )
    validation_labels = validation["y"].to_numpy(dtype="int64")
    scores = {
        name: {
            "metrics": binary_metrics(validation_labels, probabilities),
            "bootstrap_95_percent_intervals": bootstrap_metric_intervals(
                validation_labels,
                probabilities,
                seed=settings.random_seed,
                replicates=bootstrap_replicates,
            ),
        }
        for name, probabilities in predictions.items()
    }
    if "gru" in models:
        seed_scores = [
            scores[f"gru_seed_{seed}"]["metrics"]
            for seed in parameters["gru"]["seeds"]
        ]
        scores["gru"]["seed_metrics_mean_std"] = {
            metric: {
                "mean": float(np.mean(values)),
                "std": float(np.std(values, ddof=1)) if len(values) > 1 else 0.0,
            }
            for metric in seed_scores[0]
            if (values := [
                float(item[metric])
                for item in seed_scores
                if item[metric] is not None
            ])
        }

    metadata = {
        "symbol": symbol,
        "timeframe": settings.primary_timeframe,
        "label_horizon_candles": settings.label_horizon_candles,
        "train_rows": len(train),
        "validation_rows": len(validation),
        "train_start": pd.Timestamp(train["timestamp"].min()).isoformat(),
        "train_end": pd.Timestamp(train["timestamp"].max()).isoformat(),
        "validation_start": pd.Timestamp(validation["timestamp"].min()).isoformat(),
        "validation_end": pd.Timestamp(validation["timestamp"].max()).isoformat(),
        "dataset_version": _dataset_version(settings),
        "code_commit": _git_commit(),
        "settings_sha256": _settings_hash(),
        "python_version": sys.version,
        "scikit_learn_version": sklearn.__version__,
        "parameters": parameters,
        "validation_scores": scores,
        "final_test_split_used": False,
    }
    model_directory.mkdir(parents=True, exist_ok=True)
    for name, model in models.items():
        if name == "gru":
            from ml.gru import save_gru_artifact

            for seed, seed_model in model.items():
                save_gru_artifact(
                    seed_model,
                    parameters[name]["per_seed"][str(seed)],
                    model_directory
                    / f"{symbol_slug}_gru_seed_{seed}.pt",
                )
            continue
        joblib.dump(model, model_directory / f"{symbol_slug}_{name}.joblib")
    result_path.write_text(
        json.dumps(metadata, indent=2, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    return metadata
