import ast
from pathlib import Path

import numpy as np
import pandas as pd

from app.core.config import get_settings
import ml.training as training_module
from ml.sequences import (
    SequenceBatch,
    build_latest_sequence,
    build_sequence_batch,
    scale_sequence_batches,
)
from ml.training import (
    base_rate_probabilities,
    binary_metrics,
    bootstrap_metric_intervals,
    persistence_probabilities,
    require_lab_host,
    train_validation_suite,
)
from ml.training_data import (
    build_train_validation_datasets,
    training_feature_paths,
)
from ml.splits import get_split


def _settings():
    settings = get_settings()
    return settings.model_copy(
        update={
            "backfill_start": "2024-06-20",
            "train_end": "2024-06-30",
            "val_end": "2024-07-07",
            "test_start": "2024-07-08",
            "test_end": "2024-07-10",
        }
    )


def _feature_rows(settings, periods=432):
    timestamps = pd.date_range(
        "2024-06-20",
        periods=periods,
        freq="h",
        tz="UTC",
    )
    index = np.arange(periods, dtype="float64")
    close = 100 + index * 0.001 + np.sin(index / 8)
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "symbol": "BTC/USDT",
            "timeframe": settings.primary_timeframe,
            "source": "synthetic",
            "close": close,
            "volume": 100 + index % 17,
            "ema_20": close - 0.2,
            "ema_50": close - 0.4,
            "atr_14": np.full(periods, 2.0),
            "rsi_14": 45 + index % 20,
            "bollinger_percent_b": np.full(periods, 0.5),
            "bollinger_bandwidth": np.full(periods, 0.1),
            "range": np.full(periods, 2.0),
            "body_ratio": np.full(periods, 0.25),
            "upper_wick": np.full(periods, 0.5),
            "lower_wick": np.full(periods, 1.0),
            "direction": np.where(index % 2, 1, -1),
            "trend_state": "range",
            "last_high_structure": pd.Series(
                [pd.NA] * periods,
                dtype="string",
            ),
            "last_low_structure": pd.Series(
                [pd.NA] * periods,
                dtype="string",
            ),
            "bullish_bos": False,
            "bearish_bos": False,
            "close_to_previous_week_high_atr": np.zeros(periods),
            "close_to_previous_week_low_atr": np.zeros(periods),
            "close_to_previous_week_close_atr": np.zeros(periods),
            "nearest_support_upper": close - 2,
            "nearest_resistance_lower": close + 2,
            "support_zone_count": np.ones(periods),
            "resistance_zone_count": np.ones(periods),
            "contested_zone_count": np.zeros(periods),
            "bullish_fvg_status": pd.Series(
                [pd.NA] * periods,
                dtype="string",
            ),
            "bearish_fvg_status": pd.Series(
                [pd.NA] * periods,
                dtype="string",
            ),
            "equal_highs": False,
            "equal_lows": False,
            "is_warmup": False,
            "gap_in_lookback": False,
        }
    )


def test_training_partition_selector_never_includes_locked_test_month(tmp_path):
    settings = get_settings().model_copy(
        update={"paths": get_settings().paths.model_copy(update={"derived": tmp_path})}
    )
    partition = tmp_path / "BTCUSDT" / settings.primary_timeframe
    partition.mkdir(parents=True)
    (partition / "2025-06.parquet").touch()
    locked_test_partition = partition / "2025-07.parquet"
    locked_test_partition.write_bytes(b"must not be read")

    paths = training_feature_paths("BTC/USDT", settings)

    assert [path.name for path in paths] == ["2025-06.parquet"]
    assert locked_test_partition not in paths


def test_latest_gru_sequence_is_finite_and_rejects_gaps():
    settings = _settings()
    features = _feature_rows(settings, periods=96)

    sequence = build_latest_sequence(features, settings=settings)

    assert sequence.shape == (1, 48, 9)
    assert np.isfinite(sequence).all()

    features.loc[95, "timestamp"] += pd.Timedelta(hours=1)
    try:
        build_latest_sequence(features, settings=settings)
    except ValueError as error:
        assert "candle gap" in str(error)
    else:
        raise AssertionError("GRU inference must reject windows containing gaps.")


def test_training_dataset_uses_only_train_and_validation_rows(monkeypatch):
    settings = _settings()
    actual_get_split = get_split
    requested_splits = []

    def record_split(data, name, active_settings):
        requested_splits.append(name)
        return actual_get_split(data, name, active_settings)

    monkeypatch.setattr("ml.training_data.get_split", record_split)

    train, validation = build_train_validation_datasets(
        _feature_rows(settings),
        settings,
    )

    train_dates = pd.to_datetime(train["timestamp"], utc=True).dt.normalize()
    validation_dates = pd.to_datetime(validation["timestamp"], utc=True).dt.normalize()
    assert requested_splits == ["train", "validation"]
    assert train_dates.max() <= pd.Timestamp(settings.train_end, tz="UTC")
    assert validation_dates.min() > pd.Timestamp(settings.train_end, tz="UTC")
    assert validation_dates.max() <= pd.Timestamp(settings.val_end, tz="UTC")
    assert train_dates.max() < validation_dates.min()


def test_training_dataset_rejects_rows_after_validation_cutoff():
    settings = _settings()
    features = _feature_rows(settings)
    features.loc[len(features)] = features.iloc[-1]
    features.loc[len(features) - 1, "timestamp"] = pd.Timestamp(
        "2024-07-08T00:00:00Z"
    )

    try:
        build_train_validation_datasets(features, settings)
    except ValueError as error:
        assert "locked-test-period" in str(error)
    else:
        raise AssertionError("Post-validation rows must be rejected.")


def test_training_code_never_calls_locked_test_split():
    project_root = Path(__file__).resolve().parents[2]
    source_files = (
        "ml/training.py",
        "ml/training_data.py",
        "ml/sequences.py",
        "ml/gru.py",
        "scripts/train_models.py",
    )
    for relative_path in source_files:
        tree = ast.parse((project_root / relative_path).read_text(encoding="utf-8"))
        calls = [
            node.func
            for node in ast.walk(tree)
            if isinstance(node, ast.Call)
            and (
                isinstance(node.func, ast.Name)
                and node.func.id == "final_test_split"
                or isinstance(node.func, ast.Attribute)
                and node.func.attr == "final_test_split"
            )
        ]
        assert not calls, f"{relative_path} calls final_test_split"


def test_existing_model_outputs_are_rejected_before_data_loading(
    tmp_path,
    monkeypatch,
):
    settings = _settings()
    model_directory = tmp_path / "ml" / "results" / "models"
    settings = settings.model_copy(
        update={
            "paths": settings.paths.model_copy(update={"models": model_directory})
        }
    )
    model_path = model_directory / "BTCUSDT_logistic_regression.joblib"
    model_path.parent.mkdir(parents=True)
    model_path.write_bytes(b"existing artifact")
    monkeypatch.setattr(training_module, "PROJECT_ROOT", tmp_path)
    monkeypatch.setattr(training_module.socket, "gethostname", lambda: "PC-13")

    def fail_if_loaded(*args, **kwargs):
        raise AssertionError("Data loading must not happen after overwrite refusal.")

    monkeypatch.setattr(training_module, "load_training_features", fail_if_loaded)

    try:
        train_validation_suite("BTC/USDT", settings=settings)
    except FileExistsError as error:
        assert str(model_path) in str(error)
    else:
        raise AssertionError("Existing model output must not be overwritten.")


def test_training_is_restricted_to_configured_lab_host(monkeypatch):
    monkeypatch.setenv("DATANEXIS_LAB_HOSTNAME", "PC-13")
    monkeypatch.setattr(training_module.socket, "gethostname", lambda: "LAPTOP")

    try:
        require_lab_host()
    except RuntimeError as error:
        assert "restricted to the lab computer" in str(error)
        assert "LAPTOP" in str(error)
    else:
        raise AssertionError("Training must be blocked outside the lab host.")


def test_training_suite_blocks_wrong_host_before_loading_data(monkeypatch):
    settings = _settings()
    monkeypatch.setenv("DATANEXIS_LAB_HOSTNAME", "PC-13")
    monkeypatch.setattr(training_module.socket, "gethostname", lambda: "LAPTOP")

    def fail_if_loaded(*args, **kwargs):
        raise AssertionError("Wrong-host check must run before data loading.")

    monkeypatch.setattr(training_module, "load_training_features", fail_if_loaded)

    try:
        train_validation_suite("BTC/USDT", settings=settings)
    except RuntimeError as error:
        assert "restricted to the lab computer" in str(error)
    else:
        raise AssertionError("Training suite must refuse to run on a laptop.")


def test_sequence_windows_spanning_a_gap_are_dropped():
    settings = _settings()
    features = _feature_rows(settings, periods=240)
    features.loc[160:, "timestamp"] += pd.Timedelta(hours=1)
    target_rows = pd.DataFrame(
        {
            "timestamp": [
                features.loc[150, "timestamp"],
                features.loc[170, "timestamp"],
            ],
            "y": [0, 1],
        }
    )

    batch = build_sequence_batch(
        features,
        target_rows,
        window_size=48,
        settings=settings,
    )

    assert batch.values.shape == (1, 48, 9)
    assert batch.timestamps.tolist() == [features.loc[150, "timestamp"]]


def test_baselines_and_metrics_are_deterministic():
    train_labels = np.asarray([0, 0, 1, 1], dtype="int64")
    train_features = pd.DataFrame({"log_return_4": [-0.1, -0.2, 0.1, 0.2]})
    validation_features = pd.DataFrame({"log_return_4": [-0.1, 0.1]})

    base_rate = base_rate_probabilities(train_labels, 2)
    persistence = persistence_probabilities(
        train_features,
        train_labels,
        validation_features,
    )
    metrics = binary_metrics(np.asarray([0, 1]), persistence)
    intervals = bootstrap_metric_intervals(
        np.asarray([0, 1]),
        persistence,
        seed=42,
        replicates=20,
    )

    np.testing.assert_allclose(base_rate, [0.5, 0.5])
    np.testing.assert_allclose(persistence, [1 / 4, 3 / 4])
    assert metrics["brier_score"] is not None
    assert intervals == bootstrap_metric_intervals(
        np.asarray([0, 1]),
        persistence,
        seed=42,
        replicates=20,
    )


def test_sequence_scaler_fits_only_training_windows():
    train = SequenceBatch(
        values=np.asarray([[[1.0, 2.0], [3.0, 4.0]]]),
        labels=np.asarray([0]),
        timestamps=pd.Series(pd.to_datetime(["2024-01-01"], utc=True)),
    )
    validation = SequenceBatch(
        values=np.asarray([[[1000.0, 2000.0], [3000.0, 4000.0]]]),
        labels=np.asarray([1]),
        timestamps=pd.Series(pd.to_datetime(["2024-02-01"], utc=True)),
    )

    scaler, scaled_train, scaled_validation = scale_sequence_batches(
        train,
        validation,
    )

    np.testing.assert_allclose(scaler.mean_, [2.0, 3.0])
    assert np.isfinite(scaled_train.values).all()
    assert np.isfinite(scaled_validation.values).all()
    assert scaled_validation.values.max() > 1000
