from datetime import timedelta
from typing import Any

import pandas as pd


def add_market_structure(
    df: pd.DataFrame,
    pivots: pd.DataFrame,
    candle_duration: timedelta,
) -> pd.DataFrame:
    result = df.copy()
    row_count = len(result)
    high_structure: list[Any] = [pd.NA] * row_count
    low_structure: list[Any] = [pd.NA] * row_count
    trend_state: list[str] = ["range"] * row_count
    bullish_bos: list[bool] = [False] * row_count
    bearish_bos: list[bool] = [False] * row_count

    confirmed_by_time: dict[pd.Timestamp, list[dict[str, Any]]] = {}
    for pivot in pivots.to_dict(orient="records"):
        confirmed_by_time.setdefault(pivot["confirmed_time"], []).append(pivot)

    previous_high: float | None = None
    previous_low: float | None = None
    latest_high: float | None = None
    latest_low: float | None = None
    latest_high_type: str | None = None
    latest_low_type: str | None = None
    previous_close: float | None = None

    for index, row in enumerate(result.itertuples(index=False)):
        close_time = row.timestamp + candle_duration
        high_confirmed_now = False
        low_confirmed_now = False
        for pivot in confirmed_by_time.get(close_time, []):
            price = float(pivot["price"])
            if pivot["type"] == "high":
                high_confirmed_now = True
                if previous_high is not None:
                    latest_high_type = "HH" if price > previous_high else (
                        "LH" if price < previous_high else "EH"
                    )
                previous_high = price
                latest_high = price
            else:
                low_confirmed_now = True
                if previous_low is not None:
                    latest_low_type = "HL" if price > previous_low else (
                        "LL" if price < previous_low else "EL"
                    )
                previous_low = price
                latest_low = price

        high_structure[index] = latest_high_type
        low_structure[index] = latest_low_type
        if latest_high_type == "HH" and latest_low_type == "HL":
            trend_state[index] = "uptrend"
        elif latest_high_type == "LH" and latest_low_type == "LL":
            trend_state[index] = "downtrend"

        close = float(row.close)
        if latest_high is not None and close > latest_high:
            bullish_bos[index] = (
                previous_close is None
                or previous_close <= latest_high
                or high_confirmed_now
            )
        if latest_low is not None and close < latest_low:
            bearish_bos[index] = (
                previous_close is None
                or previous_close >= latest_low
                or low_confirmed_now
            )
        previous_close = close

    result["last_high_structure"] = pd.Series(
        high_structure, index=result.index, dtype="string"
    ).ffill()
    result["last_low_structure"] = pd.Series(
        low_structure, index=result.index, dtype="string"
    ).ffill()
    result["trend_state"] = pd.Series(trend_state, index=result.index, dtype="string")
    result["bullish_bos"] = bullish_bos
    result["bearish_bos"] = bearish_bos
    return result
