from typing import Any

import pandas as pd

from app.schemas.ohlcv import timeframe_to_timedelta


def _sample_records(frame: pd.DataFrame) -> list[dict[str, Any]]:
    return frame.head(5).to_dict(orient="records")


def _result(
    name: str,
    count: int,
    samples: list[dict[str, Any]],
) -> dict[str, Any]:
    return {
        "name": name,
        "passed": count == 0,
        "count": count,
        "samples": samples[:5],
    }


def check_duplicate_timestamps(df: pd.DataFrame) -> dict[str, Any]:
    duplicates = df.loc[df["timestamp"].duplicated(keep=False)]
    return _result(
        "duplicate_timestamps",
        len(duplicates),
        _sample_records(duplicates),
    )


def check_non_monotonic_timestamps(df: pd.DataFrame) -> dict[str, Any]:
    timestamps = pd.to_datetime(df["timestamp"], utc=True, errors="coerce")
    offending = timestamps.diff().lt(pd.Timedelta(0))
    rows = df.loc[offending.fillna(False)]
    return _result(
        "non_monotonic_timestamps",
        len(rows),
        _sample_records(rows),
    )


def check_missing_candles(df: pd.DataFrame, timeframe: str) -> dict[str, Any]:
    interval = pd.Timedelta(timeframe_to_timedelta(timeframe))
    timestamps = (
        pd.to_datetime(df["timestamp"], utc=True, errors="coerce")
        .dropna()
        .drop_duplicates()
        .sort_values()
        .reset_index(drop=True)
    )
    samples: list[dict[str, Any]] = []
    count = 0

    for previous, current in zip(timestamps, timestamps.iloc[1:]):
        difference = current - previous
        missing = int(difference // interval) - 1
        if missing > 0:
            count += 1
            samples.append(
                {
                    "gap_start": previous,
                    "gap_end": current,
                    "missing_candles": missing,
                }
            )

    return _result("missing_candles", count, samples)


def check_ohlc_consistency(df: pd.DataFrame) -> dict[str, Any]:
    high = pd.to_numeric(df["high"], errors="coerce")
    low = pd.to_numeric(df["low"], errors="coerce")
    open_price = pd.to_numeric(df["open"], errors="coerce")
    close = pd.to_numeric(df["close"], errors="coerce")
    invalid = (
        high.lt(pd.concat([open_price, close], axis=1).max(axis=1))
        | low.gt(pd.concat([open_price, close], axis=1).min(axis=1))
        | high.lt(low)
    ).fillna(False)
    rows = df.loc[invalid]
    return _result("ohlc_consistency", len(rows), _sample_records(rows))


def check_non_positive_prices(df: pd.DataFrame) -> dict[str, Any]:
    price_columns = ["open", "high", "low", "close"]
    prices = df[price_columns].apply(pd.to_numeric, errors="coerce")
    invalid = prices.le(0).any(axis=1)
    rows = df.loc[invalid]
    return _result("non_positive_prices", len(rows), _sample_records(rows))


def check_negative_volume(df: pd.DataFrame) -> dict[str, Any]:
    volume = pd.to_numeric(df["volume"], errors="coerce")
    rows = df.loc[volume.lt(0)]
    return _result("negative_volume", len(rows), _sample_records(rows))


def check_null_values(df: pd.DataFrame) -> dict[str, Any]:
    rows = df.loc[df.isna().any(axis=1)]
    return _result("null_values", len(rows), _sample_records(rows))


def run_all_checks(df: pd.DataFrame, timeframe: str) -> list[dict[str, Any]]:
    return [
        check_duplicate_timestamps(df),
        check_non_monotonic_timestamps(df),
        check_missing_candles(df, timeframe),
        check_ohlc_consistency(df),
        check_non_positive_prices(df),
        check_negative_volume(df),
        check_null_values(df),
    ]
