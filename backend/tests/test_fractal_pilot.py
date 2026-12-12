import numpy as np
import pandas as pd
import pytest

from app.core.config import get_settings
from ml.fractal_pilot import _frame_arrays
from ml.fractal_path_colab import _retrieve_paths


def _settings():
    return get_settings().model_copy(
        update={"train_end": "2021-02-28", "val_end": "2021-09-30"}
    )


def _features(days=273):
    timestamps = pd.date_range(
        "2021-01-01", periods=days * 24, freq="h", tz="UTC"
    )
    index = np.arange(len(timestamps), dtype="float64")
    close = 100 + 0.0008 * index + 2.0 * np.sin(index / 31)
    open_price = close - 0.1 * np.cos(index / 7)
    high = np.maximum(open_price, close) + 0.4
    low = np.minimum(open_price, close) - 0.4
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "timeframe": "1h",
            "symbol": "BTC/USDT",
            "close": close,
            "volume": 100 + (index % 29),
            "atr_14": np.full(len(index), 1.25),
            "range": high - low,
            "body_ratio": np.abs(close - open_price) / (high - low),
            "upper_wick": high - np.maximum(open_price, close),
            "lower_wick": np.minimum(open_price, close) - low,
            "direction": np.sign(close - open_price),
            "rsi_14": 48 + 5 * np.sin(index / 43),
            "ema_20": close - 0.2,
            "ema_50": close - 0.4,
            "bollinger_percent_b": 0.5 + 0.2 * np.sin(index / 19),
            "bollinger_bandwidth": np.full(len(index), 0.025),
            "trend_state": "range",
            "last_high_structure": "HH",
            "last_low_structure": "HL",
            "bullish_bos": False,
            "bearish_bos": False,
            "close_to_previous_week_high_atr": 1.0,
            "close_to_previous_week_low_atr": -1.0,
            "close_to_previous_week_close_atr": 0.0,
            "nearest_support_upper": close - 1.0,
            "nearest_resistance_lower": close + 1.0,
            "support_zone_count": 1,
            "resistance_zone_count": 1,
            "contested_zone_count": 0,
            "bullish_fvg_status": "open",
            "bearish_fvg_status": "filled",
            "equal_highs": False,
            "equal_lows": False,
            "is_warmup": False,
            "gap_in_lookback": False,
        }
    )


def test_pilot_arrays_are_engineered_and_horizon_purged_by_split():
    arrays, summary = _frame_arrays("BTC/USDT", _features(), _settings())

    assert arrays["BTCUSDT_train_x"].shape[1:] == (48, 9)
    assert arrays["BTCUSDT_train_y"].shape[1:] == (24,)
    assert arrays["BTCUSDT_eval_x"].shape[1:] == (48, 9)
    assert arrays["BTCUSDT_eval_y"].shape[1:] == (24,)
    assert arrays["BTCUSDT_candidate_shapes"].shape[1:] == (48,)
    assert arrays["BTCUSDT_candidate_paths"].shape[1:] == (24,)
    assert arrays["BTCUSDT_eval_shapes"].shape[1:] == (48,)
    assert np.isfinite(arrays["BTCUSDT_train_x"]).all()
    assert np.isfinite(arrays["BTCUSDT_eval_y"]).all()

    train_end_ns = pd.Timestamp("2021-02-28T23:59:59.999999999Z").value
    val_end_ns = pd.Timestamp("2021-09-30T23:59:59.999999999Z").value
    assert arrays["BTCUSDT_train_path_ends_ns"].max() <= train_end_ns
    assert arrays["BTCUSDT_early_val_path_ends_ns"].max() < arrays[
        "BTCUSDT_eval_times_ns"
    ].min()
    assert arrays["BTCUSDT_eval_path_ends_ns"].max() <= val_end_ns
    assert summary["evaluation"]["count"] >= 30
    assert summary["early_validation"]["end_utc"] < summary["evaluation_start_utc"]


def test_pilot_rejects_any_row_after_validation_end():
    data = _features()
    data.loc[len(data)] = data.iloc[-1]
    data.loc[len(data) - 1, "timestamp"] = pd.Timestamp("2021-10-01T00:00:00Z")

    with pytest.raises(ValueError, match="exceed val_end"):
        _frame_arrays("BTC/USDT", data, _settings())


def test_gap_removes_crossing_query_windows_and_analog_paths():
    data = _features()
    gap_row = 135 * 24 + 12
    data = data.drop(index=gap_row).reset_index(drop=True)

    arrays, _ = _frame_arrays("BTC/USDT", data, _settings())

    query_times = arrays["BTCUSDT_eval_times_ns"]
    assert not np.any(query_times == pd.Timestamp("2021-05-16T11:00:00Z").value)
    candidate_times = arrays["BTCUSDT_candidate_times_ns"]
    assert not np.any(candidate_times == pd.Timestamp("2021-05-15T12:00:00Z").value)


def test_pilot_requires_hourly_data():
    data = _features()
    data["timeframe"] = "4h"

    with pytest.raises(ValueError, match="primary 1h timeframe"):
        _frame_arrays("BTC/USDT", data, _settings())


def test_retrieval_baselines_exclude_candidates_not_finished_before_query_window():
    hour_ns = 3_600_000_000_000
    query_start = 10 * 72 * hour_ns
    candidate_times = np.asarray(
        [index * 72 * hour_ns for index in range(10)] + [query_start - 24 * hour_ns],
        dtype="int64",
    )
    candidate_shapes = np.zeros((len(candidate_times), 48), dtype="float32")
    candidate_paths = np.repeat(
        np.arange(len(candidate_times), dtype="float32")[:, None], 24, axis=1
    )

    euclidean, dtw, euclidean_counts, dtw_counts = _retrieve_paths(
        np.zeros((1, 48), dtype="float32"),
        np.asarray([query_start], dtype="int64"),
        candidate_shapes,
        candidate_paths,
        candidate_times,
    )

    assert euclidean.shape == dtw.shape == (1, 24)
    assert euclidean_counts == dtw_counts == [10]
    np.testing.assert_allclose(euclidean[0], 4.5)
    np.testing.assert_allclose(dtw[0], 4.5)
