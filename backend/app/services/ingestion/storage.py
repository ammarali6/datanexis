from datetime import datetime

import pandas as pd

from app.core.config import get_settings
from app.schemas.ohlcv import OHLCV_COLUMNS, enforce_schema


def _as_utc_timestamp(value: datetime | int | float | str | pd.Timestamp) -> pd.Timestamp:
    if isinstance(value, (int, float)):
        return pd.to_datetime(value, unit="ms", utc=True)
    return pd.to_datetime(value, utc=True)


def save_raw(df: pd.DataFrame) -> None:
    data = enforce_schema(df)
    if data.empty:
        return

    raw_path = get_settings().paths.raw
    data["_month"] = data["timestamp"].dt.strftime("%Y-%m")
    for (symbol, timeframe, month), monthly_data in data.groupby(
        ["symbol", "timeframe", "_month"], sort=True
    ):
        partition_path = raw_path / str(symbol).replace("/", "") / str(timeframe)
        partition_path.mkdir(parents=True, exist_ok=True)
        file_path = partition_path / f"{month}.parquet"

        frames = [monthly_data.drop(columns="_month")]
        if file_path.exists():
            frames.insert(0, enforce_schema(pd.read_parquet(file_path)))

        merged = enforce_schema(pd.concat(frames, ignore_index=True))
        merged = (
            merged.drop_duplicates(subset=["timestamp"], keep="first")
            .sort_values("timestamp")
            .reset_index(drop=True)
        )
        merged.to_parquet(file_path, index=False)


def load_raw(
    symbol: str,
    timeframe: str,
    start: datetime | int | float | str | pd.Timestamp | None = None,
    end: datetime | int | float | str | pd.Timestamp | None = None,
) -> pd.DataFrame:
    empty = pd.DataFrame(columns=OHLCV_COLUMNS)
    partition_path = (
        get_settings().paths.raw / symbol.replace("/", "") / timeframe
    )
    if not partition_path.is_dir():
        return enforce_schema(empty)

    start_timestamp = None if start is None else _as_utc_timestamp(start)
    end_timestamp = None if end is None else _as_utc_timestamp(end)
    start_month = (
        None if start_timestamp is None else start_timestamp.strftime("%Y-%m")
    )
    end_month = None if end_timestamp is None else end_timestamp.strftime("%Y-%m")

    monthly_files = sorted(partition_path.glob("*.parquet"))
    selected_files = [
        path
        for path in monthly_files
        if (start_month is None or path.stem >= start_month)
        and (end_month is None or path.stem <= end_month)
    ]
    if not selected_files:
        return enforce_schema(empty)

    data = enforce_schema(
        pd.concat(
            [pd.read_parquet(path) for path in selected_files],
            ignore_index=True,
        )
    )
    if start_timestamp is not None:
        data = data.loc[data["timestamp"] >= start_timestamp]
    if end_timestamp is not None:
        data = data.loc[data["timestamp"] <= end_timestamp]

    return (
        data.drop_duplicates(subset=["timestamp"], keep="last")
        .sort_values("timestamp")
        .reset_index(drop=True)
    )
