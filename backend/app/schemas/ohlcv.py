from datetime import timedelta

import pandas as pd


OHLCV_COLUMNS = [
    "timestamp",
    "open",
    "high",
    "low",
    "close",
    "volume",
    "symbol",
    "timeframe",
    "source",
]


def enforce_schema(df: pd.DataFrame) -> pd.DataFrame:
    missing_columns = [column for column in OHLCV_COLUMNS if column not in df.columns]
    if missing_columns:
        raise ValueError(f"OHLCV data is missing columns: {missing_columns}")

    result = df.loc[:, OHLCV_COLUMNS].copy()
    timestamps = result["timestamp"]
    if pd.api.types.is_numeric_dtype(timestamps.dtype):
        result["timestamp"] = pd.to_datetime(
            timestamps, unit="ms", utc=True, errors="raise"
        )
    else:
        result["timestamp"] = pd.to_datetime(timestamps, utc=True, errors="raise")

    for column in ("open", "high", "low", "close", "volume"):
        result[column] = result[column].astype("float64")

    for column in ("symbol", "timeframe", "source"):
        result[column] = result[column].astype("string")

    return result


def timeframe_to_timedelta(timeframe: str) -> timedelta:
    durations = {
        "5m": timedelta(minutes=5),
        "15m": timedelta(minutes=15),
        "1h": timedelta(hours=1),
        "4h": timedelta(hours=4),
        "1d": timedelta(days=1),
    }
    try:
        return durations[timeframe]
    except KeyError as exc:
        raise ValueError(f"Unsupported timeframe: {timeframe}") from exc
