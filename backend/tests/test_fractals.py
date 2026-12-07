from pathlib import Path

import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

import app.api.routes as api_routes
from app.core.config import get_settings
from app.main import create_app
from app.services.fractals import find_fractals_in_data, summarize_fractal_paths
from app.services.history import load_analysis_features


def _features(rows=360):
    index = np.arange(rows, dtype="float64")
    close = 100.0 + 0.03 * index + 2.5 * np.sin(index / 7.0)
    return pd.DataFrame(
        {
            "timestamp": pd.date_range(
                "2024-01-01", periods=rows, freq="h", tz="UTC"
            ),
            "timeframe": "1h",
            "close": close,
            "atr_14": 1.0 + (index % 5) / 10.0,
            "is_warmup": False,
            "gap_in_lookback": False,
        }
    )


def _settings(**changes):
    return get_settings().model_copy(
        update={
            "fractal_window_candles": 4,
            "fractal_horizon_candles": 3,
            "analog_k": 8,
            "analog_min_samples": 2,
            **changes,
        }
    )


def test_fractal_candidates_are_complete_non_overlapping_and_atr_normalized():
    settings = _settings()
    data = _features()
    target_index = 250
    result = find_fractals_in_data(
        data,
        data.loc[target_index, "timestamp"],
        settings=settings,
    )

    assert result.unavailable_reason is None
    assert len(result.analogs) == settings.analog_k
    query_window_start = target_index - settings.fractal_window_candles + 1
    minimum_spacing = settings.fractal_window_candles + settings.fractal_horizon_candles
    selected = result.analogs["row_index"].to_list()
    assert all(
        candidate + settings.fractal_horizon_candles < query_window_start
        for candidate in selected
    )
    assert all(
        abs(left - right) >= minimum_spacing
        for position, left in enumerate(selected)
        for right in selected[position + 1 :]
    )
    for path in result.analogs["path_atr"]:
        assert len(path) == settings.fractal_horizon_candles + 1
        assert path[0] == 0.0
        assert np.isfinite(path).all()


def test_fractal_results_do_not_change_when_rows_after_as_of_are_appended():
    settings = _settings()
    data = _features()
    target_index = 250
    target_time = data.loc[target_index, "timestamp"]

    full = find_fractals_in_data(data, target_time, settings=settings)
    truncated = find_fractals_in_data(
        data.iloc[: target_index + 1], target_time, settings=settings
    )

    pd.testing.assert_frame_equal(full.analogs, truncated.analogs)


def test_query_window_gap_returns_no_paths():
    settings = _settings()
    data = _features()
    target_index = 250
    target_time = data.loc[target_index, "timestamp"]
    data = data.drop(index=target_index - 1).reset_index(drop=True)

    result = find_fractals_in_data(data, target_time, settings=settings)

    assert result.analogs.empty
    assert result.unavailable_reason == "gap_in_query_window"


def test_candidates_flagged_warmup_or_gap_are_excluded():
    settings = _settings()
    data = _features()
    data.loc[:199, "is_warmup"] = True
    data.loc[200:243, "gap_in_lookback"] = True
    target_index = 250

    result = find_fractals_in_data(
        data,
        data.loc[target_index, "timestamp"],
        settings=settings,
    )

    assert result.analogs.empty
    assert result.unavailable_reason == "no_complete_gap_free_candidate_paths"


def test_outcome_groups_report_path_quantiles_and_sample_status():
    settings = _settings()
    data = _features()
    target_index = 250
    result = find_fractals_in_data(
        data,
        data.loc[target_index, "timestamp"],
        settings=settings,
    )

    groups = summarize_fractal_paths(result, settings)

    assert {group["outcome"] for group in groups} == {"up", "down"}
    assert sum(group["n"] for group in groups) == len(result.analogs)
    assert all(len(group["path"]) == settings.fractal_horizon_candles + 1 for group in groups if group["n"])
    assert all(
        group["status"] in {"ok", "insufficient_evidence"}
        for group in groups
    )
    for group in groups:
        if group["n"]:
            first = group["path"][0]
            assert first["step"] == 0
            assert first["median_atr_multiple"] == 0.0
            assert first["q25_price"] == result.query_close
            assert first["median_price"] == result.query_close
            assert first["q75_price"] == result.query_close


def test_short_history_has_explicit_unavailable_reason():
    settings = _settings()
    data = _features(rows=20)
    target_index = 2

    result = find_fractals_in_data(
        data,
        data.loc[target_index, "timestamp"],
        settings=settings,
    )

    assert result.analogs.empty
    assert result.unavailable_reason == "insufficient_query_history"


def test_feature_loader_does_not_open_post_validation_partitions(
    monkeypatch, tmp_path
):
    settings = get_settings()
    derived = tmp_path / "derived"
    partition = derived / "BTCUSDT" / "1h"
    partition.mkdir(parents=True)
    pd.DataFrame(
        {"timestamp": [pd.Timestamp("2025-06-30T23:00:00Z")], "close": [100.0]}
    ).to_parquet(partition / "2025-06.parquet", index=False)
    pd.DataFrame(
        {"timestamp": [pd.Timestamp("2025-07-01T00:00:00Z")], "close": [101.0]}
    ).to_parquet(partition / "2025-07.parquet", index=False)
    paths = settings.paths.model_copy(update={"derived": derived})
    settings = settings.model_copy(update={"paths": paths})
    original_read_parquet = pd.read_parquet
    opened_partitions = []

    def read_parquet(path, *args, **kwargs):
        opened_partitions.append(Path(path).name)
        return original_read_parquet(path, *args, **kwargs)

    monkeypatch.setattr(pd, "read_parquet", read_parquet)
    features, effective_as_of, _ = load_analysis_features(
        "BTC/USDT",
        "1h",
        "2025-08-01T00:00:00Z",
        settings,
    )

    assert opened_partitions == ["2025-06.parquet"]
    assert features["timestamp"].tolist() == [pd.Timestamp("2025-06-30T23:00:00Z")]
    assert effective_as_of == pd.Timestamp("2025-07-01T00:00:00Z")


def test_fractals_endpoint_returns_historical_label_and_backend_paths(
    monkeypatch, tmp_path
):
    settings = _settings()
    data = _features()
    latest_open = data.iloc[-1]["timestamp"]
    monkeypatch.setattr(
        api_routes,
        "load_analysis_features",
        lambda symbol, timeframe, t, selected_settings: (
            data,
            pd.Timestamp(t),
            pd.Timestamp(t),
        ),
    )
    app = create_app(settings, f"sqlite:///{tmp_path / 'fractals-api.db'}")

    response = TestClient(app).get(
        "/fractals",
        params={
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "t": (latest_open + pd.Timedelta(hours=1)).isoformat(),
        },
    )

    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["method"] == "z_normalized_close_window_euclidean"
    assert payload["horizon_candles"] == settings.fractal_horizon_candles
    assert "not forecasts" in payload["label"]
    assert payload["analogs"]
    assert len(payload["analogs"][0]["path"]) == settings.fractal_horizon_candles + 1
    assert {group["outcome"] for group in payload["outcome_groups"]} == {
        "up",
        "down",
    }
