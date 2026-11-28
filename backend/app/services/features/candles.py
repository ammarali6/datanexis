import numpy as np
import pandas as pd


def add_candle_geometry(df: pd.DataFrame) -> pd.DataFrame:
    result = df.copy()
    open_price = result["open"]
    close = result["close"]

    result["body"] = (close - open_price).abs()
    result["upper_wick"] = result["high"] - pd.concat(
        [open_price, close], axis=1
    ).max(axis=1)
    result["lower_wick"] = pd.concat(
        [open_price, close], axis=1
    ).min(axis=1) - result["low"]
    result["range"] = result["high"] - result["low"]
    result["body_ratio"] = (
        result["body"].div(result["range"]).where(result["range"].ne(0), 0)
    )
    result["direction"] = np.select(
        [close.gt(open_price), close.lt(open_price)],
        [1, -1],
        default=0,
    ).astype("int8")

    return result
