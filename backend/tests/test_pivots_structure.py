import pandas as pd

from app.services.features.pivots import add_pivots
from app.services.features.structure import add_market_structure


def _price_frame() -> pd.DataFrame:
    high = [8, 10, 8, 12, 9, 11, 8, 9, 7, 13, 4]
    low = [5, 6, 3, 6, 4, 5, 2, 4, 3, 3, 0.5]
    close = [6, 7, 5, 8, 7, 10, 7, 8, 6, 12, 1]
    return pd.DataFrame(
        {
            "timestamp": pd.date_range(
                "2025-01-01T00:00:00Z",
                periods=len(high),
                freq="h",
            ),
            "open": [(high_value + low_value) / 2 for high_value, low_value in zip(high, low)],
            "high": high,
            "low": low,
            "close": close,
        }
    )


def test_pivots_appear_only_at_confirmation_and_structure_uses_closes() -> None:
    frame = _price_frame()
    duration = pd.Timedelta(hours=1)

    with_pivots, pivot_table = add_pivots(frame, 1, duration)
    result = add_market_structure(with_pivots, pivot_table, duration)

    assert pd.isna(result.loc[1, "last_pivot_high_price"])
    assert result.loc[2, "last_pivot_high_price"] == 10
    first_high = pivot_table.loc[pivot_table["type"] == "high"].iloc[0]
    assert first_high["pivot_time"] == frame.loc[1, "timestamp"]
    assert first_high["confirmed_time"] == frame.loc[2, "timestamp"] + duration
    assert result.loc[5, "trend_state"] == "uptrend"
    assert result.loc[7, "trend_state"] == "downtrend"
    assert result.loc[9, "bullish_bos"]
    assert result.loc[10, "bearish_bos"]
