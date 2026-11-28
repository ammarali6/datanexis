from datetime import timedelta
from typing import Any

import numpy as np
import pandas as pd


def add_imbalance_features(
    df: pd.DataFrame,
    pivots: pd.DataFrame,
    candle_duration: timedelta,
    atr_column: str,
    fvg_candles: int,
    fvg_min_atr: float,
    equal_level_atr: float,
    equal_level_min_pivots: int,
) -> pd.DataFrame:
    result = df.copy()
    row_count = len(result)
    timestamps = result["timestamp"].reset_index(drop=True)
    highs = result["high"].to_numpy()
    lows = result["low"].to_numpy()
    closes = result["close"].to_numpy()
    atr_values = result[atr_column].to_numpy()

    pivots_by_confirmation: dict[pd.Timestamp, list[dict[str, Any]]] = {}
    for pivot in pivots.to_dict(orient="records"):
        pivots_by_confirmation.setdefault(pivot["confirmed_time"], []).append(pivot)

    fvg_values: dict[str, list[Any]] = {
        f"{direction}_fvg_{field}": [None] * row_count
        for direction in ("bullish", "bearish")
        for field in ("lower", "upper", "status", "time")
    }
    latest_gaps: dict[str, dict[str, Any] | None] = {
        "bullish": None,
        "bearish": None,
    }
    prior_pivots: dict[str, list[float]] = {"high": [], "low": []}
    equal_flags = {"high": [False] * row_count, "low": [False] * row_count}
    equal_levels: dict[str, list[float | None]] = {
        "high": [None] * row_count,
        "low": [None] * row_count,
    }
    equal_counts: dict[str, list[int | None]] = {
        "high": [None] * row_count,
        "low": [None] * row_count,
    }
    latest_equal_level: dict[str, float | None] = {"high": None, "low": None}
    latest_equal_count: dict[str, int | None] = {"high": None, "low": None}

    for index in range(row_count):
        if index > 0:
            for direction, gap in latest_gaps.items():
                if gap is None or gap["status"] == "filled":
                    continue
                if direction == "bullish":
                    if lows[index] <= gap["lower"]:
                        gap["status"] = "filled"
                    elif lows[index] <= gap["upper"]:
                        gap["status"] = "partially filled"
                else:
                    if highs[index] >= gap["upper"]:
                        gap["status"] = "filled"
                    elif highs[index] >= gap["lower"]:
                        gap["status"] = "partially filled"

        if index >= fvg_candles - 1:
            reference_index = index - fvg_candles + 1
            atr = atr_values[index]
            if pd.notna(atr):
                bullish_size = lows[index] - highs[reference_index]
                bearish_size = lows[reference_index] - highs[index]
                if (
                    bullish_size > 0
                    and bullish_size >= fvg_min_atr * atr
                ):
                    latest_gaps["bullish"] = {
                        "lower": float(highs[reference_index]),
                        "upper": float(lows[index]),
                        "status": "open",
                        "time": timestamps.iloc[index],
                    }
                if (
                    bearish_size > 0
                    and bearish_size >= fvg_min_atr * atr
                ):
                    latest_gaps["bearish"] = {
                        "lower": float(highs[index]),
                        "upper": float(lows[reference_index]),
                        "status": "open",
                        "time": timestamps.iloc[index],
                    }

        for direction, gap in latest_gaps.items():
            if gap is not None:
                fvg_values[f"{direction}_fvg_lower"][index] = gap["lower"]
                fvg_values[f"{direction}_fvg_upper"][index] = gap["upper"]
                fvg_values[f"{direction}_fvg_status"][index] = gap["status"]
                fvg_values[f"{direction}_fvg_time"][index] = gap["time"]

        close_time = timestamps.iloc[index] + candle_duration
        for pivot in pivots_by_confirmation.get(close_time, []):
            pivot_type = pivot["type"]
            price = float(pivot["price"])
            tolerance = equal_level_atr * atr_values[index]
            matches = [
                prior_price
                for prior_price in prior_pivots[pivot_type]
                if abs(price - prior_price) <= tolerance
            ]
            if len(matches) + 1 >= equal_level_min_pivots:
                equal_flags[pivot_type][index] = True
                pool_prices = [*matches, price]
                latest_equal_level[pivot_type] = float(np.mean(pool_prices))
                latest_equal_count[pivot_type] = len(pool_prices)
            prior_pivots[pivot_type].append(price)

        for pivot_type in ("high", "low"):
            equal_levels[pivot_type][index] = latest_equal_level[pivot_type]
            equal_counts[pivot_type][index] = latest_equal_count[pivot_type]

    for direction in ("bullish", "bearish"):
        for field in ("lower", "upper"):
            result[f"{direction}_fvg_{field}"] = fvg_values[
                f"{direction}_fvg_{field}"
            ]
        result[f"{direction}_fvg_status"] = pd.Series(
            fvg_values[f"{direction}_fvg_status"],
            index=result.index,
            dtype="string",
        )
        result[f"{direction}_fvg_time"] = fvg_values[f"{direction}_fvg_time"]

    for pivot_type, name in (("high", "highs"), ("low", "lows")):
        result[f"equal_{name}"] = equal_flags[pivot_type]
        result[f"equal_{name}_level"] = equal_levels[pivot_type]
        result[f"equal_{name}_pivot_count"] = equal_counts[pivot_type]

    return result
