import json
from datetime import datetime

import pandas as pd

from app.core.config import Settings
from app.schemas.ohlcv import timeframe_to_timedelta


def dataset_version(settings: Settings) -> str:
    manifest_path = settings.paths.cleaned / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Dataset manifest not found: {manifest_path}")
    with manifest_path.open(encoding="utf-8") as manifest_file:
        manifest = json.load(manifest_file)
    version = manifest.get("dataset_version")
    if not isinstance(version, str) or not version:
        raise ValueError(f"Dataset manifest has no dataset_version: {manifest_path}")
    return version


def analysis_candle_bounds(
    symbol: str,
    timeframe: str,
    settings: Settings,
) -> tuple[pd.Timestamp | None, pd.Timestamp | None, pd.Timestamp]:
    """Return first/last closed candle times without reading post-validation files.

    Only the timestamp column is read, and monthly paths are constructed from
    the configured timeframe start through the validation cutoff. Later
    partitions are neither enumerated nor opened.
    """
    if symbol not in settings.symbols:
        raise ValueError(f"Unknown symbol: {symbol}")
    if timeframe not in settings.timeframes:
        raise ValueError(f"Unknown timeframe: {timeframe}")

    cutoff = pd.Timestamp(settings.val_end, tz="UTC") + pd.Timedelta(days=1)
    partition = settings.paths.cleaned / symbol.replace("/", "") / timeframe
    if not partition.is_dir():
        return None, None, cutoff

    configured_start = settings.timeframe_start_dates.get(
        timeframe,
        settings.backfill_start,
    )
    first_month = pd.Timestamp(configured_start, tz="UTC").replace(day=1)
    last_month = (cutoff - pd.Timedelta(nanoseconds=1)).replace(day=1)
    if first_month > last_month:
        return None, None, cutoff

    month_starts = pd.date_range(first_month, last_month, freq="MS")
    earliest: pd.Timestamp | None = None
    latest: pd.Timestamp | None = None
    candle_duration = pd.Timedelta(timeframe_to_timedelta(timeframe))
    for month_start in month_starts:
        path = partition / f"{month_start:%Y-%m}.parquet"
        if not path.is_file():
            continue
        frame = pd.read_parquet(
            path,
            columns=["timestamp"],
            filters=[("timestamp", "<", cutoff.to_pydatetime())],
        )
        if frame.empty:
            continue
        opens = pd.to_datetime(frame["timestamp"], utc=True)
        closes = opens + candle_duration
        closed = opens.lt(cutoff) & closes.le(cutoff)
        if not bool(closed.any()):
            continue
        first_close = closes.loc[closed].min()
        last_close = closes.loc[closed].max()
        earliest = first_close if earliest is None else min(earliest, first_close)
        latest = last_close if latest is None else max(latest, last_close)

    return earliest, latest, cutoff


def load_analysis_candles(
    symbol: str,
    timeframe: str,
    as_of: datetime | str | pd.Timestamp | None,
    settings: Settings,
) -> tuple[pd.DataFrame, pd.Timestamp, pd.Timestamp]:
    """Load closed candles without opening partitions beyond validation.

    The returned tuple is `(candles, effective_as_of, cutoff)`. The cutoff is
    the requested as-of time capped at the end of the configured validation
    period. Monthly partition selection and Parquet filters both apply it.
    """
    if symbol not in settings.symbols:
        raise ValueError(f"Unknown symbol: {symbol}")
    if timeframe not in settings.timeframes:
        raise ValueError(f"Unknown timeframe: {timeframe}")

    now = pd.Timestamp.now(tz="UTC")
    requested = now if as_of is None else pd.Timestamp(as_of)
    requested = (
        requested.tz_localize("UTC")
        if requested.tzinfo is None
        else requested.tz_convert("UTC")
    )
    if requested > now:
        raise ValueError("The requested time is in the future.")

    validation_end = pd.Timestamp(settings.val_end, tz="UTC") + pd.Timedelta(days=1)
    cutoff = min(requested, validation_end)
    partition = settings.paths.cleaned / symbol.replace("/", "") / timeframe
    if not partition.is_dir():
        raise FileNotFoundError(
            f"No {timeframe} data found for {symbol}."
        )

    last_allowed_month = (cutoff - pd.Timedelta(nanoseconds=1)).strftime("%Y-%m")
    paths = [
        path
        for path in sorted(partition.glob("*.parquet"))
        if path.stem <= last_allowed_month
    ]
    if not paths:
        raise FileNotFoundError(
            f"No {timeframe} data found for {symbol} before {cutoff.isoformat()}."
        )

    frames: list[pd.DataFrame] = []
    for path in paths:
        frame = pd.read_parquet(
            path,
            filters=[("timestamp", "<", cutoff.to_pydatetime())],
        )
        if not frame.empty:
            frames.append(frame)
    if not frames:
        raise FileNotFoundError(
            f"No {timeframe} candles found for {symbol} before {cutoff.isoformat()}."
        )

    candles = pd.concat(frames, ignore_index=True)
    candles["timestamp"] = pd.to_datetime(candles["timestamp"], utc=True)
    candle_close_times = candles["timestamp"] + pd.Timedelta(
        timeframe_to_timedelta(timeframe)
    )
    candles = (
        candles.loc[
            candles["timestamp"].lt(cutoff) & candle_close_times.le(cutoff)
        ]
        .sort_values("timestamp")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    if candles.empty:
        raise FileNotFoundError(
            "No closed candles are available at the requested time."
        )

    effective_as_of = pd.Timestamp(candles.iloc[-1]["timestamp"]) + pd.Timedelta(
        timeframe_to_timedelta(timeframe)
    )
    return candles, effective_as_of, cutoff


def load_analysis_features(
    symbol: str,
    timeframe: str,
    as_of: datetime | str | pd.Timestamp | None,
    settings: Settings,
) -> tuple[pd.DataFrame, pd.Timestamp, pd.Timestamp]:
    """Load derived feature rows without opening post-validation partitions."""
    if symbol not in settings.symbols:
        raise ValueError(f"Unknown symbol: {symbol}")
    if timeframe not in settings.timeframes:
        raise ValueError(f"Unknown timeframe: {timeframe}")

    now = pd.Timestamp.now(tz="UTC")
    requested = now if as_of is None else pd.Timestamp(as_of)
    requested = (
        requested.tz_localize("UTC")
        if requested.tzinfo is None
        else requested.tz_convert("UTC")
    )
    if requested > now:
        raise ValueError("The requested time is in the future.")

    validation_end = pd.Timestamp(settings.val_end, tz="UTC") + pd.Timedelta(days=1)
    cutoff = min(requested, validation_end)
    partition = settings.paths.derived / symbol.replace("/", "") / timeframe
    if not partition.is_dir():
        raise FileNotFoundError(
            f"No {timeframe} feature data found for {symbol}."
        )

    last_allowed_month = (cutoff - pd.Timedelta(nanoseconds=1)).strftime("%Y-%m")
    paths = [
        path
        for path in sorted(partition.glob("*.parquet"))
        if path.stem <= last_allowed_month
    ]
    if not paths:
        raise FileNotFoundError(
            f"No {timeframe} feature data found for {symbol} before {cutoff.isoformat()}."
        )

    frames: list[pd.DataFrame] = []
    for path in paths:
        frame = pd.read_parquet(
            path,
            filters=[("timestamp", "<", cutoff.to_pydatetime())],
        )
        if not frame.empty:
            frames.append(frame)
    if not frames:
        raise FileNotFoundError(
            f"No {timeframe} features found for {symbol} before {cutoff.isoformat()}."
        )

    features = pd.concat(frames, ignore_index=True)
    features["timestamp"] = pd.to_datetime(features["timestamp"], utc=True)
    candle_close_times = features["timestamp"] + pd.Timedelta(
        timeframe_to_timedelta(timeframe)
    )
    features = (
        features.loc[
            features["timestamp"].lt(cutoff) & candle_close_times.le(cutoff)
        ]
        .sort_values("timestamp")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    if features.empty:
        raise FileNotFoundError(
            "No closed feature rows are available at the requested time."
        )

    effective_as_of = pd.Timestamp(features.iloc[-1]["timestamp"]) + pd.Timedelta(
        timeframe_to_timedelta(timeframe)
    )
    return features, effective_as_of, cutoff
