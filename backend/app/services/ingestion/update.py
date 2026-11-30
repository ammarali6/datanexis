import json
from dataclasses import dataclass
from datetime import datetime

import pandas as pd

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.schemas.ohlcv import enforce_schema, timeframe_to_timedelta
from app.services.evidence_service import validate_market
from app.services.features.pipeline import compute_features, save_derived
from app.services.ingestion.fetcher import drop_unfinished_candle, fetch_ohlcv
from app.services.ingestion.storage import load_raw, save_raw
from app.services.validation.cleaner import clean, save_cleaned
from app.services.validation.report import write_quality_outputs


logger = get_logger(__name__)


@dataclass(frozen=True)
class DataUpdateSummary:
    symbol: str
    timeframe: str
    rows_fetched: int
    rows_cleaned: int
    rows_with_features: int
    rows_removed: dict[str, int]
    dataset_version: str
    rebuilt: bool


def _utc_timestamp(value: datetime | pd.Timestamp | None) -> pd.Timestamp:
    timestamp = pd.Timestamp.now(tz="UTC") if value is None else pd.Timestamp(value)
    if timestamp.tzinfo is None:
        return timestamp.tz_localize("UTC")
    return timestamp.tz_convert("UTC")


def _dataset_source(settings: Settings) -> str | None:
    sources: set[str] = set()
    for path in settings.paths.raw.rglob("*.parquet"):
        sources.update(
            pd.read_parquet(path, columns=["source"])["source"]
            .dropna()
            .astype(str)
            .unique()
        )
    if len(sources) > 1:
        raise ValueError(
            "Raw history contains multiple exchange sources; refusing to mix data."
        )
    return next(iter(sources), None)


def _requires_rebuild(symbol: str, timeframe: str, settings: Settings) -> bool:
    symbol_partition = symbol.replace("/", "")
    raw_partition = settings.paths.raw / symbol_partition / timeframe
    cleaned_partition = settings.paths.cleaned / symbol_partition / timeframe
    derived_partition = settings.paths.derived / symbol_partition / timeframe
    raw_months = {path.stem for path in raw_partition.glob("*.parquet")}
    cleaned_months = {path.stem for path in cleaned_partition.glob("*.parquet")}
    derived_months = {path.stem for path in derived_partition.glob("*.parquet")}
    return raw_months != cleaned_months or cleaned_months != derived_months


def update_market_data(
    symbol: str,
    timeframe: str,
    now: datetime | pd.Timestamp | None = None,
    settings: Settings | None = None,
) -> DataUpdateSummary:
    settings = settings or get_settings()
    validate_market(symbol, timeframe, settings)
    cutoff = _utc_timestamp(now)
    configured_start = pd.Timestamp(
        settings.timeframe_start_dates.get(timeframe, settings.backfill_start),
        tz="UTC",
    )
    previous = load_raw(symbol, timeframe)
    source = _dataset_source(settings) or settings.exchange
    if not previous.empty:
        previous_sources = set(previous["source"].dropna().astype(str))
        if previous_sources != {source}:
            raise ValueError(
                f"Existing {symbol} {timeframe} raw data uses "
                f"{sorted(previous_sources)}, expected {source}."
            )
        start = max(
            configured_start,
            previous["timestamp"].max()
            + pd.Timedelta(timeframe_to_timedelta(timeframe)),
        )
    else:
        start = configured_start

    fetched = pd.DataFrame(columns=previous.columns)
    if start < cutoff:
        fetched = fetch_ohlcv(
            symbol,
            timeframe,
            since=start,
            until=cutoff,
            exchange_id=source,
        )
        fetched = enforce_schema(fetched)
        if not fetched.empty:
            if set(fetched["symbol"].astype(str)) != {symbol}:
                raise ValueError("Fetcher returned candles for an unexpected symbol.")
            if set(fetched["timeframe"].astype(str)) != {timeframe}:
                raise ValueError("Fetcher returned candles for an unexpected timeframe.")
            if set(fetched["source"].astype(str)) != {source}:
                raise ValueError(
                    "Fetcher returned data from a source other than the pinned exchange."
                )
            fetched = fetched.loc[fetched["timestamp"] >= start]
            fetched = drop_unfinished_candle(fetched, timeframe, cutoff)
            fetched = fetched.sort_values("timestamp").reset_index(drop=True)

    rows_cleaned = 0
    rows_with_features = 0
    rows_removed: dict[str, int] = {}
    rebuilt = not fetched.empty or _requires_rebuild(symbol, timeframe, settings)
    if rebuilt:
        combined = previous
        if not fetched.empty:
            combined = (
                pd.concat([previous, fetched], ignore_index=True)
                .drop_duplicates(subset=["timestamp"], keep="first")
                .sort_values("timestamp")
                .reset_index(drop=True)
            )
        cleaned, rows_removed = clean(combined, timeframe)
        features = compute_features(cleaned, timeframe, settings)
        save_cleaned(cleaned)
        save_derived(features, settings, overwrite=True)
        if not fetched.empty:
            save_raw(fetched)
        rows_cleaned = len(cleaned)
        rows_with_features = len(features)
        logger.info(
            "Updated %s %s: fetched %s closed rows, rebuilt %s feature rows",
            symbol,
            timeframe,
            len(fetched),
            rows_with_features,
        )

    _, manifest_path = write_quality_outputs(
        {(symbol, timeframe): rows_removed},
        settings,
    )
    with manifest_path.open(encoding="utf-8") as manifest_file:
        manifest = json.load(manifest_file)
    dataset_version = manifest.get("dataset_version")
    if not isinstance(dataset_version, str) or not dataset_version:
        raise ValueError(f"Dataset manifest has no version: {manifest_path}")
    return DataUpdateSummary(
        symbol=symbol,
        timeframe=timeframe,
        rows_fetched=len(fetched),
        rows_cleaned=rows_cleaned,
        rows_with_features=rows_with_features,
        rows_removed=rows_removed,
        dataset_version=dataset_version,
        rebuilt=rebuilt,
    )
