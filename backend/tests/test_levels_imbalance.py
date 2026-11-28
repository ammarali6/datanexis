import pandas as pd

from app.services.features.imbalance import add_imbalance_features
from app.services.features.levels import add_previous_week_levels
from app.services.features.pivots import PIVOT_COLUMNS
from app.services.features.zones import add_support_resistance_zones


def _frame(
    timestamps: list[str],
    highs: list[float],
    lows: list[float],
    closes: list[float],
) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "timestamp": pd.to_datetime(timestamps, utc=True),
            "open": closes,
            "high": highs,
            "low": lows,
            "close": closes,
            "volume": [1.0] * len(closes),
            "symbol": ["BTC/USDT"] * len(closes),
            "timeframe": ["1h"] * len(closes),
            "source": ["test"] * len(closes),
            "atr_14": [1.0] * len(closes),
        }
    )


def test_previous_week_levels_are_available_from_new_week() -> None:
    frame = _frame(
        [
            "2025-01-05T22:00:00Z",
            "2025-01-05T23:00:00Z",
            "2025-01-06T00:00:00Z",
            "2025-01-06T01:00:00Z",
        ],
        [100, 120, 115, 118],
        [90, 95, 100, 101],
        [95, 110, 105, 117],
    )

    result = add_previous_week_levels(frame, "atr_14")

    assert pd.isna(result.loc[1, "previous_week_high"])
    assert result.loc[2, "previous_week_high"] == 120
    assert result.loc[2, "previous_week_low"] == 90
    assert result.loc[2, "previous_week_close"] == 110
    assert result.loc[2, "close_to_previous_week_high_atr"] == -15


def test_fvg_status_progresses_from_open_to_filled() -> None:
    frame = _frame(
        [f"2025-01-01T{hour:02d}:00:00Z" for hour in range(8)],
        [10, 11, 13, 12.5, 11, 11.5, 12, 10],
        [8, 9, 12, 11, 9.5, 10, 11, 8.5],
        [9, 10, 12.5, 12, 10, 11, 11.5, 9],
    )
    empty_pivots = pd.DataFrame(columns=PIVOT_COLUMNS)

    result = add_imbalance_features(
        frame,
        empty_pivots,
        pd.Timedelta(hours=1),
        "atr_14",
        fvg_candles=3,
        fvg_min_atr=0.25,
        equal_level_atr=0.10,
        equal_level_min_pivots=2,
    )

    assert result.loc[2, "bullish_fvg_status"] == "open"
    assert result.loc[3, "bullish_fvg_status"] == "partially filled"
    assert result.loc[4, "bullish_fvg_status"] == "filled"
    assert result.loc[4, "bearish_fvg_status"] == "open"
    assert result.loc[5, "bearish_fvg_status"] == "partially filled"
    assert result.loc[6, "bearish_fvg_status"] == "filled"


def test_equal_highs_and_protocol_zones_use_confirmed_pivots() -> None:
    timestamps = pd.date_range("2025-01-01T00:00:00Z", periods=5, freq="h")
    frame = _frame(
        [timestamp.isoformat() for timestamp in timestamps],
        [110, 108, 111, 109, 112],
        [90, 92, 91, 93, 92],
        [107, 107, 108, 108, 109],
    )
    pivots = pd.DataFrame(
        [
            {
                "type": "high",
                "pivot_time": timestamps[0],
                "price": 105.0,
                "confirmed_time": timestamps[0] + pd.Timedelta(hours=1),
            },
            {
                "type": "high",
                "pivot_time": timestamps[2],
                "price": 105.05,
                "confirmed_time": timestamps[2] + pd.Timedelta(hours=1),
            },
        ],
        columns=PIVOT_COLUMNS,
    )

    imbalance = add_imbalance_features(
        frame,
        pivots,
        pd.Timedelta(hours=1),
        "atr_14",
        fvg_candles=3,
        fvg_min_atr=0.25,
        equal_level_atr=0.10,
        equal_level_min_pivots=2,
    )
    zones = add_support_resistance_zones(
        frame,
        pivots,
        pd.Timedelta(hours=1),
        "atr_14",
        cluster_atr_multiplier=0.5,
        boundary_atr_multiplier=0.10,
        minimum_touches=2,
        expiry_candles=1000,
    )

    assert not imbalance.loc[0, "equal_highs"]
    assert imbalance.loc[2, "equal_highs"]
    assert imbalance.loc[2, "equal_highs_pivot_count"] == 2
    assert zones.loc[2, "support_zone_count"] == 1
    assert zones.loc[2, "nearest_support_lower"] < zones.loc[2, "nearest_support_upper"]
    assert zones.loc[2, "nearest_support_touch_count"] == 2
