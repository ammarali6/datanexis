from datetime import timedelta
from typing import Any

import pandas as pd


PIVOT_COLUMNS = ["type", "pivot_time", "price", "confirmed_time"]


def add_pivots(
    df: pd.DataFrame,
    pivot_window: int,
    candle_duration: timedelta,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    result = df.copy()
    high_prices = result["high"].to_numpy()
    low_prices = result["low"].to_numpy()
    timestamps = result["timestamp"].reset_index(drop=True)
    row_count = len(result)

    high_price_at_confirmation: list[float | None] = [None] * row_count
    high_time_at_confirmation: list[Any] = [pd.NaT] * row_count
    low_price_at_confirmation: list[float | None] = [None] * row_count
    low_time_at_confirmation: list[Any] = [pd.NaT] * row_count
    pivots: list[dict[str, Any]] = []

    for confirmation_index in range(pivot_window, row_count):
        pivot_index = confirmation_index - pivot_window
        left_start = pivot_index - pivot_window
        if left_start < 0:
            continue

        left_high = high_prices[left_start:pivot_index]
        right_high = high_prices[pivot_index + 1 : confirmation_index + 1]
        left_low = low_prices[left_start:pivot_index]
        right_low = low_prices[pivot_index + 1 : confirmation_index + 1]

        if (
            high_prices[pivot_index] > left_high.max()
            and high_prices[pivot_index] >= right_high.max()
        ):
            pivot_time = timestamps.iloc[pivot_index]
            confirmed_time = timestamps.iloc[confirmation_index] + candle_duration
            high_price_at_confirmation[confirmation_index] = float(
                high_prices[pivot_index]
            )
            high_time_at_confirmation[confirmation_index] = pivot_time
            pivots.append(
                {
                    "type": "high",
                    "pivot_time": pivot_time,
                    "price": float(high_prices[pivot_index]),
                    "confirmed_time": confirmed_time,
                }
            )

        if (
            low_prices[pivot_index] < left_low.min()
            and low_prices[pivot_index] <= right_low.min()
        ):
            pivot_time = timestamps.iloc[pivot_index]
            confirmed_time = timestamps.iloc[confirmation_index] + candle_duration
            low_price_at_confirmation[confirmation_index] = float(
                low_prices[pivot_index]
            )
            low_time_at_confirmation[confirmation_index] = pivot_time
            pivots.append(
                {
                    "type": "low",
                    "pivot_time": pivot_time,
                    "price": float(low_prices[pivot_index]),
                    "confirmed_time": confirmed_time,
                }
            )

    result["last_pivot_high_price"] = pd.Series(
        high_price_at_confirmation, index=result.index, dtype="float64"
    ).ffill()
    result["last_pivot_high_time"] = pd.Series(
        high_time_at_confirmation, index=result.index
    ).ffill()
    result["last_pivot_low_price"] = pd.Series(
        low_price_at_confirmation, index=result.index, dtype="float64"
    ).ffill()
    result["last_pivot_low_time"] = pd.Series(
        low_time_at_confirmation, index=result.index
    ).ffill()

    return result, pd.DataFrame(pivots, columns=PIVOT_COLUMNS)
