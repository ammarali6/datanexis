import json

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.export_daily_bias_dataset import EXPORT_COLUMNS, export_daily_bias_dataset
from app.main import create_app
from app.services.bias import _atr_before, _bootstrap_rate, _resolve_path, build_daily_bias_rows


def _settings_and_rows(tmp_path, *, days=180):
    settings = get_settings()
    paths = settings.paths.model_copy(
        update={
            "raw": tmp_path / "raw",
            "cleaned": tmp_path / "cleaned",
            "derived": tmp_path / "derived",
            "models": tmp_path / "models",
        }
    )
    settings = settings.model_copy(
        update={
            "paths": paths,
            "train_end": "2024-03-31",
            "val_end": "2024-06-29",
        }
    )
    timestamps = pd.date_range(
        "2024-01-01", periods=days * 24, freq="h", tz="UTC"
    )
    day_numbers = np.arange(len(timestamps)) // 24
    daily_base = 100.0 + day_numbers * 0.05
    direction = np.where(day_numbers % 2 == 0, 0.1, -0.1)
    close = daily_base + direction
    frame = pd.DataFrame(
        {
            "timestamp": timestamps,
            "open": daily_base,
            "high": daily_base + 1.0,
            "low": daily_base - 1.0,
            "close": close,
            "volume": 10.0,
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "source": "synthetic",
        }
    )
    partition = settings.paths.cleaned / "BTCUSDT" / "1h"
    partition.mkdir(parents=True)
    frame = frame.assign(month=frame["timestamp"].dt.strftime("%Y-%m"))
    for month, monthly in frame.groupby("month", sort=True):
        monthly.drop(columns="month").to_parquet(partition / f"{month}.parquet", index=False)
    settings.paths.cleaned.joinpath("manifest.json").write_text(
        json.dumps({"dataset_version": "bias-test"}), encoding="utf-8"
    )
    return settings, frame.drop(columns="month").reset_index(drop=True)


def test_daily_bias_api_reports_validation_baselines_and_pending_model(tmp_path):
    settings, frame = _settings_and_rows(tmp_path)
    later_partition = settings.paths.cleaned / "BTCUSDT" / "1h" / "2024-07.parquet"
    later_partition.write_bytes(b"post-validation sentinel; must not be read")
    client = TestClient(create_app(settings))

    response = client.get(
        "/bias/daily",
        params={"symbol": "BTC/USDT", "t": "2024-06-30T00:00:00Z"},
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "model_pending"
    assert payload["model_status"] == "not_trained"
    assert payload["prediction_probability_bullish"] is None
    assert payload["train_sample_count"] > 30
    assert payload["validation_sample_count"] > 30
    assert payload["calibration_sample_count"] + payload["evaluation_sample_count"] == payload["validation_sample_count"]
    assert payload["calibration_end"] < payload["evaluation_start"]
    assert [item["name"] for item in payload["baselines"]] == [
        "training_base_rate",
        "previous_day_persistence",
    ]
    assert 0.0 <= payload["baselines"][0]["training_bullish_rate"] <= 1.0
    assert payload["baselines"][1]["training_bullish_rate"] is None
    assert all(item["validation_accuracy"]["status"] == "ok" for item in payload["baselines"])
    assert all(
        item["validation_accuracy"]["n"] == payload["evaluation_sample_count"]
        for item in payload["baselines"]
    )
    assert all(
        item["validation_accuracy_bootstrap_95"]["low"] is not None
        for item in payload["baselines"]
    )
    assert payload["validation_end"] == "2024-06-28"
    assert payload["as_of"] == "2024-06-29T00:00:00Z"


def test_daily_bias_features_do_not_use_label_day_ohlc(tmp_path):
    _, frame = _settings_and_rows(tmp_path)
    cutoff = pd.Timestamp("2024-06-30", tz="UTC")
    day = pd.Timestamp("2024-02-20", tz="UTC")
    original = build_daily_bias_rows(frame, cutoff)
    changed = frame.copy()
    selected = changed["timestamp"].dt.floor("D").eq(day)
    last = changed.index[selected][-1]
    changed.loc[last, ["high", "low", "close"]] = [110.0, 89.0, 90.0]
    updated = build_daily_bias_rows(changed, cutoff)

    original_row = original.loc[original["day"].eq(day)].iloc[0]
    updated_row = updated.loc[updated["day"].eq(day)].iloc[0]
    feature_columns = [
        "prior_return_1d",
        "prior_return_3d",
        "prior_return_7d",
        "prior_volatility_14d_pct",
        "prior_day_range_pct",
        "prior_day_direction",
    ]
    pd.testing.assert_series_equal(
        original_row[feature_columns], updated_row[feature_columns]
    )
    assert original_row["target_bullish"] != updated_row["target_bullish"]


def test_daily_bias_as_of_truncation_matches_truncated_dataset(tmp_path):
    full_settings, _ = _settings_and_rows(tmp_path / "full")
    short_settings, _ = _settings_and_rows(tmp_path / "short", days=110)
    client_full = TestClient(create_app(full_settings))
    client_short = TestClient(create_app(short_settings))
    as_of = "2024-04-15T00:00:00Z"

    full = client_full.get(
        "/bias/daily", params={"symbol": "BTC/USDT", "t": as_of}
    )
    short = client_short.get(
        "/bias/daily", params={"symbol": "BTC/USDT", "t": as_of}
    )

    assert full.status_code == short.status_code == 200
    assert full.json() == short.json()


def test_bias_check_endpoint_resolves_target_and_returns_session_comparison(tmp_path):
    settings, frame = _settings_and_rows(tmp_path)
    entered_at = pd.Timestamp("2024-01-05T12:00:00Z")
    row_index = int(frame.index[frame["timestamp"].eq(entered_at)][0])
    frame.loc[row_index, ["high", "low"]] = [103.0, 99.5]
    partition = settings.paths.cleaned / "BTCUSDT" / "1h" / "2024-01.parquet"
    month_frame = pd.read_parquet(partition)
    month_frame.loc[month_frame["timestamp"].eq(entered_at), ["high", "low"]] = [103.0, 99.5]
    month_frame.to_parquet(partition, index=False)
    client = TestClient(create_app(settings))

    response = client.get(
        "/bias/check",
        params={
            "symbol": "BTC/USDT",
            "direction": "long",
            "entered_at": entered_at.isoformat(),
            "entry_price": 100.0,
        },
    )

    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "target_hit"
    assert payload["resolved_at"] == "2024-01-05T13:00:00Z"
    assert payload["bars_observed"] == 1
    assert payload["atr_at_entry"] == 2.0
    assert payload["comparison"]["session"] == "london"
    assert payload["comparison"]["n"] > 0
    assert payload["comparison"]["target_rate_bootstrap_95"]["low"] is None
    assert payload["comparison"]["target_rate"]["n"] == (
        payload["comparison"]["target_hits"] + payload["comparison"]["invalidations"]
    )


def test_bias_check_rejects_locked_test_dates_and_unaligned_times(tmp_path):
    settings, _ = _settings_and_rows(tmp_path)
    client = TestClient(create_app(settings))

    outside = client.get(
        "/bias/check",
        params={
            "symbol": "BTC/USDT",
            "direction": "long",
            "entered_at": "2025-07-01T00:00:00Z",
            "entry_price": 100,
        },
    )
    unaligned = client.get(
        "/bias/check",
        params={
            "symbol": "BTC/USDT",
            "direction": "long",
            "entered_at": "2024-01-05T12:30:00Z",
            "entry_price": 100,
        },
    )

    assert outside.status_code == 422
    assert "training/validation" in outside.json()["detail"]
    assert unaligned.status_code == 422
    assert "exact UTC 1h" in unaligned.json()["detail"]


def test_bias_check_path_handles_ambiguous_unresolved_and_gap_cases():
    timestamps = pd.date_range("2024-01-01", periods=3, freq="h", tz="UTC")
    frame = pd.DataFrame(
        {
            "timestamp": timestamps,
            "open": [100.0] * 3,
            "high": [102.0, 101.0, 101.0],
            "low": [98.0, 99.0, 99.0],
            "close": [100.0] * 3,
        }
    )

    ambiguous = _resolve_path(frame, 0, "long", 100.0, 2.0, 1.0, 1.0, 2)
    unresolved = _resolve_path(frame.iloc[1:].copy(), 0, "long", 100.0, 2.0, 1.0, 1.0, 2)
    gap_frame = frame.iloc[[1, 2]].copy()
    gap_frame["timestamp"] = [timestamps[0], timestamps[2]]
    gap = _resolve_path(gap_frame, 0, "long", 100.0, 2.0, 1.0, 1.0, 2)

    assert ambiguous["status"] == "ambiguous_same_bar"
    assert unresolved["status"] == "unresolved"
    assert gap["status"] == "data_gap"


def test_bias_check_atr_is_unavailable_when_pre_entry_window_has_a_gap():
    timestamps = pd.date_range("2024-01-01", periods=40, freq="h", tz="UTC")
    frame = pd.DataFrame(
        {
            "timestamp": timestamps.delete(20),
            "open": [100.0] * 39,
            "high": [101.0] * 39,
            "low": [99.0] * 39,
            "close": [100.0] * 39,
        }
    )

    assert _atr_before(frame, 25) is None


def test_bias_check_bootstrap_interval_is_deterministic_and_withholds_small_samples():
    first = _bootstrap_rate(60, 100, 42)
    second = _bootstrap_rate(60, 100, 42)
    small = _bootstrap_rate(6, 10, 42)

    assert first == second
    assert first.low is not None and first.low < 0.6 < first.high
    assert small.low is None and small.high is None


def test_daily_bias_export_is_engineered_train_validation_only(tmp_path):
    settings, _ = _settings_and_rows(tmp_path)
    settings = settings.model_copy(update={"symbols": ["BTC/USDT"]})
    sentinel = settings.paths.cleaned / "BTCUSDT" / "1h" / "2024-07.parquet"
    sentinel.write_bytes(b"post-validation sentinel; must not be read")
    output_path = tmp_path / "private" / "daily_bias_train_validation.csv"

    csv_path, metadata_path = export_daily_bias_dataset(output_path, settings)

    export = pd.read_csv(csv_path)
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    assert export.columns.tolist() == EXPORT_COLUMNS
    assert set(export["split"]) == {"train", "validation"}
    assert export["day"].max() <= settings.val_end
    assert metadata["locked_test_start"] == settings.test_start
    assert metadata["csv_sha256"]
    assert metadata["rows_by_symbol_and_split"]["BTC/USDT"]["train"] > 0
    assert metadata["rows_by_symbol_and_split"]["BTC/USDT"]["validation"] > 0


def test_daily_bias_export_refuses_to_overwrite_existing_files(tmp_path):
    settings, _ = _settings_and_rows(tmp_path)
    settings = settings.model_copy(update={"symbols": ["BTC/USDT"]})
    output_path = tmp_path / "daily_bias_train_validation.csv"
    export_daily_bias_dataset(output_path, settings)

    try:
        export_daily_bias_dataset(output_path, settings)
    except FileExistsError:
        pass
    else:
        raise AssertionError("An existing export must never be overwritten.")
