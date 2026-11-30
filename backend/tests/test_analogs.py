import numpy as np
import pandas as pd
import pytest

from app.core.config import get_settings
from app.services.analogs.retrieval import find_analogs, find_analogs_in_data
from app.services.analogs.uncertainty import summarize
from app.services.analogs.vectors import (
    eligible_vectors,
    feature_columns,
    fit_scaler,
)


def _features(rows=100):
    settings = get_settings()
    timestamps = pd.date_range(
        "2024-06-28", periods=rows, freq="h", tz="UTC"
    )
    index = np.arange(rows, dtype="float64")
    close = 100.0 + index * 0.1 + np.sin(index / 3)
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "close": close,
            "ema_20": close - 0.2 * np.cos(index / 4),
            "ema_50": close - 0.4 * np.sin(index / 5),
            "atr_14": 1.0 + (index % 7) / 10,
            "rsi_14": 40.0 + index % 20,
            "bollinger_percent_b": (index % 10) / 10,
            "bollinger_bandwidth": 0.1 + (index % 5) / 100,
            "trend_state": np.where(index % 3 == 0, "uptrend", "range"),
            "nearest_support_upper": close - 2.0,
            "nearest_resistance_lower": close + 2.0,
            "is_warmup": False,
            "gap_in_lookback": False,
        }
    )


def test_candidates_respect_horizon_and_recent_exclusion(tmp_path):
    settings = get_settings()
    data = _features()
    target_index = 80
    result = find_analogs_in_data(
        data,
        data.loc[target_index, "timestamp"],
        settings=settings,
        scaler_path=tmp_path / "scaler.json",
    )

    minimum_separation = max(
        settings.label_horizon_candles,
        settings.analog_recent_exclusion_candles,
    )
    assert not result.empty
    assert (result["row_index"] <= target_index - minimum_separation).all()
    assert (
        target_index - result["row_index"]
        >= settings.analog_recent_exclusion_candles
    ).all()
    row_indices = result["row_index"].to_numpy()
    assert all(
        abs(left - right) >= settings.analog_min_spacing_candles
        for position, left in enumerate(row_indices)
        for right in row_indices[position + 1 :]
    )
    assert len(result) <= settings.analog_k
    assert len(result) < settings.analog_k


def test_analogs_are_restricted_to_the_primary_timeframe():
    settings = get_settings()

    with pytest.raises(ValueError, match="only on 1h"):
        find_analogs("BTC/USDT", "5m", "2024-01-01T00:00:00Z", settings=settings)


def test_missing_zone_snapshots_are_capped_not_removed():
    settings = get_settings()
    data = _features()
    data["nearest_support_upper"] = np.nan
    data["nearest_resistance_lower"] = np.nan

    eligible, _, _ = eligible_vectors(data, settings)

    assert len(eligible) == len(data)
    assert eligible["nearest_support_distance_atr"].eq(
        settings.zone_distance_cap_atr
    ).all()
    assert eligible["nearest_resistance_distance_atr"].eq(
        settings.zone_distance_cap_atr
    ).all()


def test_scaler_ignores_rows_after_train_end():
    settings = get_settings()
    original = _features()
    changed = original.copy()
    later_rows = pd.to_datetime(changed["timestamp"], utc=True).dt.normalize() > pd.Timestamp(
        settings.train_end, tz="UTC"
    )
    for column in feature_columns(settings):
        if column in changed.columns:
            changed.loc[later_rows, column] = -999999.0
    for column in ("close", "ema_20", "ema_50", "atr_14", "nearest_support_upper", "nearest_resistance_lower"):
        changed.loc[later_rows, column] = -999999.0

    first = fit_scaler(original, settings)
    second = fit_scaler(changed, settings)

    assert first["fit_rows"] == second["fit_rows"]
    np.testing.assert_allclose(first["mean"], second["mean"], rtol=0, atol=0)
    np.testing.assert_allclose(first["scale"], second["scale"], rtol=0, atol=0)


def test_analog_results_are_unchanged_when_future_rows_are_removed(tmp_path):
    settings = get_settings()
    data = _features()
    target_index = 80
    target_time = data.loc[target_index, "timestamp"]
    full = find_analogs_in_data(
        data,
        target_time,
        settings=settings,
        scaler_path=tmp_path / "full-scaler.json",
    )
    truncated = find_analogs_in_data(
        data.iloc[: target_index + 1],
        target_time,
        settings=settings,
        scaler_path=tmp_path / "truncated-scaler.json",
    )

    pd.testing.assert_frame_equal(full, truncated)


def test_wilson_interval_for_fifty_of_one_hundred():
    analogs = pd.DataFrame(
        {
            "is_up": [True] * 50 + [False] * 50,
            "forward_return": [0.01] * 50 + [-0.01] * 50,
        }
    )

    result = summarize(analogs)

    assert result["up_share"] == 0.5
    assert abs(result["confidence_interval"][0] - 0.404) < 0.001
    assert abs(result["confidence_interval"][1] - 0.596) < 0.001


def test_small_analog_sample_reports_insufficient_evidence():
    analogs = pd.DataFrame(
        {
            "is_up": [True] * 5,
            "forward_return": [0.01] * 5,
        }
    )

    result = summarize(analogs)

    assert result["status"] == "insufficient_evidence"
    assert result["n"] == 5
    assert result["up_share"] is None
    assert result["confidence_interval"] is None
