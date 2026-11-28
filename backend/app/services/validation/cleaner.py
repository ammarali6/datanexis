from datetime import datetime

import pandas as pd

from app.core.config import get_settings
from app.schemas.ohlcv import OHLCV_COLUMNS, enforce_schema
from app.services.validation.checks import check_missing_candles


def clean(df: pd.DataFrame, timeframe: str) -> tuple[pd.DataFrame, dict[str, int]]:
    data = (
        enforce_schema(df)
        .sort_values("timestamp", na_position="last", kind="stable")
        .reset_index(drop=True)
    )
    removed = {
        "duplicate_timestamps": 0,
        "null_values": 0,
        "ohlc_inconsistency": 0,
        "non_positive_prices": 0,
        "negative_volume": 0,
        "gaps_flagged": 0,
    }

    duplicate_mask = data["timestamp"].duplicated(keep="first")
    removed["duplicate_timestamps"] = int(duplicate_mask.sum())
    data = data.loc[~duplicate_mask].copy()

    null_mask = data.isna().any(axis=1)
    removed["null_values"] = int(null_mask.sum())
    data = data.loc[~null_mask].copy()

    high = data["high"]
    low = data["low"]
    open_price = data["open"]
    close = data["close"]
    ohlc_invalid = (
        high.lt(pd.concat([open_price, close], axis=1).max(axis=1))
        | low.gt(pd.concat([open_price, close], axis=1).min(axis=1))
        | high.lt(low)
    )
    removed["ohlc_inconsistency"] = int(ohlc_invalid.sum())
    data = data.loc[~ohlc_invalid].copy()

    price_columns = ["open", "high", "low", "close"]
    non_positive = data[price_columns].le(0).any(axis=1)
    removed["non_positive_prices"] = int(non_positive.sum())
    data = data.loc[~non_positive].copy()

    negative_volume = data["volume"].lt(0)
    removed["negative_volume"] = int(negative_volume.sum())
    data = data.loc[~negative_volume].copy()

    gaps = check_missing_candles(data, timeframe)
    removed["gaps_flagged"] = int(gaps["count"])

    return enforce_schema(data.loc[:, OHLCV_COLUMNS].reset_index(drop=True)), removed


def save_cleaned(df: pd.DataFrame) -> None:
    data = enforce_schema(df)
    if data.empty:
        return

    cleaned_path = get_settings().paths.cleaned
    data = data.assign(_month=data["timestamp"].dt.strftime("%Y-%m"))
    for (symbol, timeframe, month), monthly_data in data.groupby(
        ["symbol", "timeframe", "_month"], sort=True
    ):
        partition = cleaned_path / str(symbol).replace("/", "") / str(timeframe)
        partition.mkdir(parents=True, exist_ok=True)
        file_path = partition / f"{month}.parquet"
        frames = [monthly_data.drop(columns="_month")]
        if file_path.exists():
            frames.insert(0, enforce_schema(pd.read_parquet(file_path)))
        merged = enforce_schema(pd.concat(frames, ignore_index=True))
        merged = (
            merged.drop_duplicates(subset=["timestamp"], keep="last")
            .sort_values("timestamp")
            .reset_index(drop=True)
        )
        merged.to_parquet(file_path, index=False)


def _as_utc_timestamp(
    value: datetime | int | float | str | pd.Timestamp,
) -> pd.Timestamp:
    if isinstance(value, (int, float)):
        return pd.to_datetime(value, unit="ms", utc=True)
    return pd.to_datetime(value, utc=True)


def load_cleaned(
    symbol: str,
    timeframe: str,
    start: datetime | int | float | str | pd.Timestamp | None = None,
    end: datetime | int | float | str | pd.Timestamp | None = None,
) -> pd.DataFrame:
    partition = (
        get_settings().paths.cleaned / symbol.replace("/", "") / timeframe
    )
    if not partition.is_dir():
        return enforce_schema(pd.DataFrame(columns=OHLCV_COLUMNS))

    start_timestamp = None if start is None else _as_utc_timestamp(start)
    end_timestamp = None if end is None else _as_utc_timestamp(end)
    start_month = (
        None if start_timestamp is None else start_timestamp.strftime("%Y-%m")
    )
    end_month = None if end_timestamp is None else end_timestamp.strftime("%Y-%m")

    paths = [
        path
        for path in sorted(partition.glob("*.parquet"))
        if (start_month is None or path.stem >= start_month)
        and (end_month is None or path.stem <= end_month)
    ]
    if not paths:
        return enforce_schema(pd.DataFrame(columns=OHLCV_COLUMNS))

    data = enforce_schema(
        pd.concat([pd.read_parquet(path) for path in paths], ignore_index=True)
    )
    if start_timestamp is not None:
        data = data.loc[data["timestamp"] >= start_timestamp]
    if end_timestamp is not None:
        data = data.loc[data["timestamp"] <= end_timestamp]
    return data.sort_values("timestamp").reset_index(drop=True)
