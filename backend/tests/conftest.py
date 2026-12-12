import json

import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app
from app.services.supabase_auth import SupabaseUser
from app.api.routes import get_current_user


def make_authenticated_client(settings):
    """Use an explicit dependency override for analytical endpoint unit tests."""
    application = create_app(settings)
    application.dependency_overrides[get_current_user] = lambda: SupabaseUser(
        id="00000000-0000-4000-8000-000000000001",
        email="test-user@example.test",
    )
    return TestClient(application)


@pytest.fixture
def synthetic_market(tmp_path):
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
            "analog_scaler_path": tmp_path / "analog_scaler.json",
        }
    )
    timestamps = pd.date_range(
        "2024-01-01",
        periods=96,
        freq="h",
        tz="UTC",
    )
    index = np.arange(len(timestamps), dtype="float64")
    close = 100 + index * 0.05 + np.sin(index / 3)
    open_price = close - 0.1
    high = np.maximum(open_price, close) + 0.5
    low = np.minimum(open_price, close) - 0.5
    data = pd.DataFrame(
        {
            "timestamp": timestamps,
            "open": open_price,
            "high": high,
            "low": low,
            "close": close,
            "volume": 10 + index,
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "source": "binance",
        }
    )
    feature_frame = data.copy()
    atr = np.full(len(data), 1.0)
    for column, values in {
        "ema_20": close - 0.2,
        "ema_50": close - 0.4,
        "rsi_14": np.full(len(data), 50.0),
        "true_range": np.full(len(data), 1.0),
        "atr_14": atr,
        "bollinger_middle": close - 0.1,
        "bollinger_upper": close + 1.0,
        "bollinger_lower": close - 1.0,
        "bollinger_percent_b": np.full(len(data), 0.55),
        "bollinger_bandwidth": np.full(len(data), 0.02),
        "body": np.abs(close - open_price),
        "upper_wick": high - np.maximum(open_price, close),
        "lower_wick": np.minimum(open_price, close) - low,
        "range": high - low,
        "body_ratio": np.abs(close - open_price) / (high - low),
        "direction": np.ones(len(data), dtype="int8"),
        "last_pivot_high_price": high - 0.2,
        "last_pivot_high_time": timestamps,
        "last_pivot_low_price": low + 0.2,
        "last_pivot_low_time": timestamps,
        "last_high_structure": np.full(len(data), "HH"),
        "last_low_structure": np.full(len(data), "HL"),
        "trend_state": np.full(len(data), "uptrend"),
        "bullish_bos": np.zeros(len(data), dtype=bool),
        "bearish_bos": np.zeros(len(data), dtype=bool),
        "previous_week_high": close + 2,
        "close_to_previous_week_high_atr": np.full(len(data), -2.0),
        "previous_week_low": close - 2,
        "close_to_previous_week_low_atr": np.full(len(data), 2.0),
        "previous_week_close": close,
        "close_to_previous_week_close_atr": np.zeros(len(data)),
        "bullish_fvg_lower": close - 0.4,
        "bullish_fvg_upper": close - 0.2,
        "bullish_fvg_status": np.full(len(data), "open"),
        "bullish_fvg_time": timestamps,
        "bearish_fvg_lower": close + 0.2,
        "bearish_fvg_upper": close + 0.4,
        "bearish_fvg_status": np.full(len(data), "partially filled"),
        "bearish_fvg_time": timestamps,
        "equal_highs": np.zeros(len(data), dtype=bool),
        "equal_highs_level": high - 0.2,
        "equal_highs_pivot_count": np.full(len(data), 2),
        "equal_lows": np.zeros(len(data), dtype=bool),
        "equal_lows_level": low + 0.2,
        "equal_lows_pivot_count": np.full(len(data), 2),
        "nearest_support_lower": close - 2,
        "nearest_support_upper": close - 1,
        "nearest_support_touch_count": np.full(len(data), 2),
        "nearest_support_first_pivot_time": timestamps,
        "nearest_support_last_touch_time": timestamps,
        "nearest_resistance_lower": close + 1,
        "nearest_resistance_upper": close + 2,
        "nearest_resistance_touch_count": np.full(len(data), 2),
        "nearest_resistance_first_pivot_time": timestamps,
        "nearest_resistance_last_touch_time": timestamps,
        "nearest_contested_lower": close - 0.1,
        "nearest_contested_upper": close + 0.1,
        "nearest_contested_touch_count": np.full(len(data), 2),
        "nearest_contested_first_pivot_time": timestamps,
        "nearest_contested_last_touch_time": timestamps,
        "support_zone_count": np.ones(len(data), dtype="int64"),
        "resistance_zone_count": np.ones(len(data), dtype="int64"),
        "contested_zone_count": np.ones(len(data), dtype="int64"),
        "nearest_support_distance_atr": np.ones(len(data)),
        "nearest_resistance_distance_atr": np.ones(len(data)),
        "gap_in_lookback": np.zeros(len(data), dtype=bool),
        "is_warmup": np.zeros(len(data), dtype=bool),
    }.items():
        feature_frame[column] = values

    for directory, frame in (
        (settings.paths.cleaned, data),
        (settings.paths.derived, feature_frame),
    ):
        partition = directory / "BTCUSDT" / "1h"
        partition.mkdir(parents=True)
        frame.to_parquet(partition / "2024-01.parquet", index=False)
    settings.paths.cleaned.joinpath("manifest.json").write_text(
        json.dumps(
            {
                "dataset_version": "synthetic",
                "source_exchange": "binance",
                "files": [],
            }
        ),
        encoding="utf-8",
    )
    return settings, timestamps, data, feature_frame
