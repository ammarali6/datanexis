import json

import joblib
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from app.main import create_app
from conftest import make_authenticated_client
from app.schemas.model import ModelPredictionPayload
from ml.features import ML_FEATURE_COLUMNS
from ml.registry import (
    GRUEnsembleAdapter,
    FeatureDriver,
    ModelMetadata,
    ModelRegistry,
    TabularModelAdapter,
)


def _validation_report(settings, symbol="BTC/USDT", dataset_version="synthetic"):
    return {
        "symbol": symbol,
        "timeframe": settings.primary_timeframe,
        "label_horizon_candles": settings.label_horizon_candles,
        "train_rows": 32,
        "validation_rows": 16,
        "train_start": "2024-01-01T00:00:00+00:00",
        "train_end": "2024-01-02T07:00:00+00:00",
        "validation_start": "2024-01-02T08:00:00+00:00",
        "validation_end": "2024-01-02T23:00:00+00:00",
        "dataset_version": dataset_version,
        "code_commit": "fixture",
        "settings_sha256": "fixture",
        "parameters": {},
        "validation_scores": {
            "logistic_regression": {
                "metrics": {
                    "balanced_accuracy": 0.51,
                    "roc_auc": 0.52,
                    "expected_calibration_error": 0.03,
                },
                "bootstrap_95_percent_intervals": {
                    "balanced_accuracy": {"low": 0.45, "high": 0.57},
                    "roc_auc": {"low": 0.46, "high": 0.58},
                },
            }
        },
        "final_test_split_used": False,
    }


def _create_logistic_artifact(settings, tmp_path, monkeypatch, dataset_version="synthetic"):
    reports = tmp_path / "reports"
    reports.mkdir()
    monkeypatch.setattr("ml.registry.RESULTS_DIRECTORY", reports)
    report = _validation_report(settings, dataset_version=dataset_version)
    (reports / "validation_scores_BTCUSDT.json").write_text(
        json.dumps(report),
        encoding="utf-8",
    )

    model_directory = settings.paths.models
    model_directory.mkdir(parents=True, exist_ok=True)
    generator = np.random.default_rng(42)
    features = pd.DataFrame(
        generator.normal(size=(64, len(ML_FEATURE_COLUMNS))),
        columns=ML_FEATURE_COLUMNS,
    )
    labels = (features.iloc[:, 0] > 0).astype("int64")
    estimator = make_pipeline(StandardScaler(), LogisticRegression(random_state=42))
    estimator.fit(features, labels)
    joblib.dump(
        estimator,
        model_directory / "BTCUSDT_logistic_regression.joblib",
    )
    return report


def test_model_prediction_api_returns_validated_deterministic_probability(
    synthetic_market,
    tmp_path,
    monkeypatch,
):
    settings, timestamps, _, _ = synthetic_market
    _create_logistic_artifact(settings, tmp_path, monkeypatch)
    client = make_authenticated_client(settings)
    params = {
        "symbol": "BTC/USDT",
        "timeframe": "1h",
        "family": "logistic_regression",
        "t": (timestamps[40] + pd.Timedelta(minutes=30)).isoformat(),
    }

    first = client.get("/model/predict", params=params)
    second = client.get("/model/predict", params=params)

    assert first.status_code == 200
    payload = first.json()
    assert payload["probability_up"] == second.json()["probability_up"]
    assert 0 <= payload["probability_up"] <= 1
    assert payload["model_version"].startswith("logistic_regression-")
    assert payload["dataset_version"] == "synthetic"
    assert payload["label_horizon_candles"] == settings.label_horizon_candles
    assert pd.Timestamp(payload["as_of"]) <= pd.Timestamp(params["t"])
    assert payload["feature_driver_evidence"]
    assert "no calibration transform" in payload["calibration_note"]


def test_model_prediction_rejects_non_primary_timeframe(synthetic_market):
    settings, _, _, _ = synthetic_market
    client = make_authenticated_client(settings)

    response = client.get(
        "/model/predict",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "4h",
            "family": "logistic_regression",
        },
    )

    assert response.status_code == 422
    assert "require the 1h timeframe" in response.json()["detail"]


def test_missing_model_artifact_is_an_explicit_service_error(
    synthetic_market,
    tmp_path,
    monkeypatch,
):
    settings, _, _, _ = synthetic_market
    reports = tmp_path / "reports"
    reports.mkdir()
    monkeypatch.setattr("ml.registry.RESULTS_DIRECTORY", reports)
    (reports / "validation_scores_BTCUSDT.json").write_text(
        json.dumps(_validation_report(settings)),
        encoding="utf-8",
    )
    client = make_authenticated_client(settings)

    response = client.get(
        "/model/predict",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "family": "logistic_regression",
        },
    )

    assert response.status_code == 503
    assert "Model artifact not found" in response.json()["detail"]


def test_model_registry_rejects_dataset_version_mismatch(
    synthetic_market,
    tmp_path,
    monkeypatch,
):
    settings, _, _, _ = synthetic_market
    _create_logistic_artifact(
        settings,
        tmp_path,
        monkeypatch,
        dataset_version="stale-version",
    )
    registry = ModelRegistry(settings)

    with pytest.raises(RuntimeError, match="Dataset version mismatch"):
        registry.load("BTC/USDT", "logistic_regression")


def test_loaded_model_saves_without_overwriting_existing_artifacts(
    synthetic_market,
    tmp_path,
    monkeypatch,
):
    settings, _, _, _ = synthetic_market
    _create_logistic_artifact(settings, tmp_path, monkeypatch)
    model = ModelRegistry(settings).load("BTC/USDT", "logistic_regression")
    export_path = tmp_path / "exported-model.joblib"

    model.save(export_path)

    assert export_path.is_file()
    with pytest.raises(FileExistsError, match="Refusing to overwrite"):
        model.save(export_path)


def test_model_validation_api_exports_validation_only_report(
    synthetic_market,
    tmp_path,
    monkeypatch,
):
    settings, _, _, _ = synthetic_market
    _create_logistic_artifact(settings, tmp_path, monkeypatch)
    client = make_authenticated_client(settings)

    response = client.get("/model/validation", params={"symbol": "BTC/USDT"})

    assert response.status_code == 200
    payload = response.json()
    assert payload["dataset_version"] == "synthetic"
    assert payload["models"]["logistic_regression"]["metrics"]["roc_auc"] == 0.52
    assert "final_test_split_used" not in payload


def test_model_prediction_schema_rejects_probability_outside_unit_interval():
    with pytest.raises(ValidationError):
        ModelPredictionPayload(
            symbol="BTC/USDT",
            timeframe="1h",
            as_of="2024-01-01T00:00:00Z",
            label_horizon_candles=4,
            model_family="logistic_regression",
            model_version="test",
            dataset_version="synthetic",
            probability_up=1.1,
            calibration_note="uncalibrated",
            feature_driver_evidence=[],
        )


def test_gru_explanations_report_local_permutation_impacts(synthetic_market):
    settings, _, _, _ = synthetic_market
    metadata = ModelMetadata(
        symbol="BTC/USDT",
        family="gru_ensemble",
        version="fixture",
        dataset_version="synthetic",
        timeframe="1h",
        label_horizon_candles=4,
        feature_columns=("a", "b"),
        validation_metrics={},
        calibration_note="uncalibrated",
    )
    model = GRUEnsembleAdapter(metadata, settings, checkpoints={42: {}})
    model.predict_proba = lambda values: 0.5 + values[:, -1, 0] * 0.1
    sequence = np.zeros((1, 48, 2), dtype="float64")
    sequence[0, :, 0] = np.linspace(-1, 1, 48)

    drivers = model.explain(sequence)

    assert drivers[0].feature == "a"
    assert drivers[0].impact > 0
    assert drivers[0].scale == "probability_change_after_within_window_permutation"


class _FakeLightGBM:
    def __init__(self):
        self.classes_ = np.array([0, 1])
        self.n_features_in_ = 2
        self.booster_ = self

    def predict_proba(self, features):
        return np.tile([0.4, 0.6], (len(features), 1))

    def predict(self, features, pred_contrib=False):
        assert pred_contrib is True
        return np.array([[0.2, -0.1, 0.3]])


def test_lightgbm_explanations_use_tree_shap_margin_contributions():
    metadata = ModelMetadata(
        symbol="BTC/USDT",
        family="lightgbm",
        version="fixture",
        dataset_version="synthetic",
        timeframe="1h",
        label_horizon_candles=4,
        feature_columns=("a", "b"),
        validation_metrics={},
        calibration_note="uncalibrated",
    )
    model = TabularModelAdapter("lightgbm", metadata, _FakeLightGBM())

    drivers = model.explain(
        pd.DataFrame([{"a": 0.1, "b": 0.2}])
    )

    assert drivers[0] == FeatureDriver("a", 0.2, "tree_shap_raw_margin")
    assert drivers[1].scale == "tree_shap_raw_margin"
