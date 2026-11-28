import pandas as pd
import pytest

from app.core.config import get_settings
from app.services.features.zones import add_support_resistance_zones, zones_at


def test_zone_distances_are_expressed_in_atr_units():
    timestamps = pd.date_range("2025-01-01", periods=2, freq="h", tz="UTC")
    candles = pd.DataFrame(
        {
            "timestamp": timestamps,
            "open": [100.0, 110.0],
            "high": [101.0, 120.0],
            "low": [99.0, 109.0],
            "close": [100.0, 110.0],
            "atr_14": [1.0, 1.0],
        }
    )
    pivots = pd.DataFrame(
        [
            {
                "type": "low",
                "pivot_time": timestamps[0],
                "price": 99.0,
                "confirmed_time": timestamps[1],
            },
            {
                "type": "high",
                "pivot_time": timestamps[1],
                "price": 120.0,
                "confirmed_time": timestamps[1] + pd.Timedelta(hours=1),
            },
        ]
    )

    result = add_support_resistance_zones(
        candles,
        pivots,
        candle_duration=pd.Timedelta(hours=1),
        atr_column="atr_14",
        cluster_atr_multiplier=0.5,
        boundary_atr_multiplier=0.1,
        minimum_touches=1,
        expiry_candles=10,
    )

    assert result.loc[1, "nearest_support_distance_atr"] == (
        get_settings().zone_distance_cap_atr
    )
    assert result.loc[1, "nearest_resistance_distance_atr"] == pytest.approx(9.9)


def test_zones_at_returns_only_zones_known_by_requested_time(tmp_path):
    settings = get_settings()
    derived = tmp_path
    partition = derived / "BTCUSDT" / "1h"
    partition.mkdir(parents=True)
    timestamps = pd.date_range("2025-01-01", periods=2, freq="h", tz="UTC")
    frame = pd.DataFrame({"timestamp": timestamps})
    for category in ("support", "resistance", "contested"):
        frame[f"nearest_{category}_lower"] = [90.0, 91.0]
        frame[f"nearest_{category}_upper"] = [92.0, 93.0]
        frame[f"nearest_{category}_touch_count"] = [2, 3]
        frame[f"nearest_{category}_last_touch_time"] = timestamps
    frame.to_parquet(partition / "2025-01.parquet", index=False)
    test_settings = settings.model_copy(
        update={"paths": settings.paths.model_copy(update={"derived": derived})}
    )

    before_second_candle_close = zones_at(
        "BTC/USDT", "1h", timestamps[1], test_settings
    )
    after_second_candle_close = zones_at(
        "BTC/USDT", "1h", timestamps[1] + pd.Timedelta(hours=1), test_settings
    )

    assert before_second_candle_close[0]["lower"] == 90.0
    assert after_second_candle_close[0]["lower"] == 91.0
    assert {zone["type"] for zone in after_second_candle_close} == {
        "support",
        "resistance",
        "contested",
    }
