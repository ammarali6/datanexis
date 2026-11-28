import numpy as np
import pandas as pd
import pytest

from app.core.config import get_settings
from ml.dataset import _drop_reason_report, build_all_datasets


def test_drop_reason_report_counts_sequential_filters_without_mutating_rows():
    settings = get_settings()
    timestamps = pd.date_range(
        "2024-06-10",
        periods=40,
        freq="h",
        tz="UTC",
    )
    timestamps = timestamps.where(
        np.arange(len(timestamps)) < 35,
        timestamps + pd.Timedelta(hours=1),
    )
    close = np.arange(len(timestamps), dtype="float64") + 100.0
    data = pd.DataFrame(
        {
            "timestamp": timestamps,
            "symbol": "BTC/USDT",
            "timeframe": settings.primary_timeframe,
            "source": "test",
            "open": close - 0.5,
            "high": close + 1.0,
            "low": close - 1.0,
            "close": close,
            "volume": 10.0,
            "ema_20": close - 0.1,
            "ema_50": close - 0.2,
            "atr_14": 1.0,
            "rsi_14": 50.0,
            "bollinger_percent_b": 0.5,
            "bollinger_bandwidth": 0.1,
            "range": 2.0,
            "body": 0.5,
            "body_ratio": 0.25,
            "upper_wick": 0.5,
            "lower_wick": 1.0,
            "direction": 1,
            "trend_state": "range",
            "last_high_structure": pd.Series([pd.NA] * 40, dtype="string"),
            "last_low_structure": pd.Series([pd.NA] * 40, dtype="string"),
            "bullish_bos": False,
            "bearish_bos": False,
            "close_to_previous_week_high_atr": 0.0,
            "close_to_previous_week_low_atr": 0.0,
            "close_to_previous_week_close_atr": 0.0,
            "nearest_support_upper": np.nan,
            "nearest_resistance_lower": np.nan,
            "support_zone_count": 0,
            "resistance_zone_count": 0,
            "contested_zone_count": 0,
            "bullish_fvg_status": pd.Series([pd.NA] * 40, dtype="string"),
            "bearish_fvg_status": pd.Series([pd.NA] * 40, dtype="string"),
            "equal_highs": False,
            "equal_lows": False,
            "is_warmup": [index < 25 for index in range(40)],
            "gap_in_lookback": False,
        }
    )
    data.loc[26, "gap_in_lookback"] = True
    data.loc[27, "rsi_14"] = np.nan
    expected_indices = [25, 28, 29, 30, 35]
    dataset = data.iloc[expected_indices][
        ["timestamp", "symbol", "timeframe", "source"]
    ].copy().reset_index(drop=True)
    dataset["y"] = [0, 1, 0, 1, 0]

    report = _drop_reason_report(data, dataset, settings)

    assert report["total_rows_before_filtering"] == 40
    assert report["rows_removed_by_reason"] == {
        "is_warmup": 25,
        "gap_in_lookback": 1,
        "missing_future_window_or_gap": 8,
        "missing_values": 1,
    }
    assert report["rows_left"] == len(dataset) == 5
    assert report["top_missing_feature_columns"] == [
        {"column": "rsi_14", "missing_count": 1}
    ]
    assert report["missing_value_counts_by_feature"]["rsi_14"] == 1
    assert report["zone_distance_missing_share_by_year"]["2024"][
        "nearest_support_distance_atr"
    ] == 1


def test_dataset_build_refuses_existing_outputs_without_overwrite(tmp_path):
    settings = get_settings()
    test_settings = settings.model_copy(
        update={"paths": settings.paths.model_copy(update={"derived": tmp_path})}
    )
    existing_dataset = tmp_path / "ml_dataset_BTCUSDT_1h.parquet"
    manifest = tmp_path / "ml_dataset_manifest.json"
    existing_dataset.write_bytes(b"existing dataset")
    manifest.write_text("existing manifest", encoding="utf-8")

    with pytest.raises(FileExistsError, match="Refusing to overwrite"):
        build_all_datasets(test_settings)

    assert existing_dataset.read_bytes() == b"existing dataset"
    assert manifest.read_text(encoding="utf-8") == "existing manifest"
