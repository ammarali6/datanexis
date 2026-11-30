import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.evidence import (
    EDUCATIONAL_DISCLAIMER,
    AnalogsPayload,
    CandlePayload,
    DataQualityPayload,
    EvidencePayload,
    FvgPayload,
    IndicatorPayload,
    LevelsPayload,
    LiquidityPayload,
    PivotPayload,
    StructurePayload,
    ZonePayload,
)
from app.schemas.ohlcv import timeframe_to_timedelta
from app.services.analogs.retrieval import find_analogs
from app.services.analogs.uncertainty import summarize
from app.services.features.zones import zones_at


def _utc_timestamp(value: datetime | str | pd.Timestamp) -> pd.Timestamp:
    timestamp = pd.Timestamp(value)
    if timestamp.tzinfo is None:
        return timestamp.tz_localize("UTC")
    return timestamp.tz_convert("UTC")


def validate_market(symbol: str, timeframe: str, settings: Settings) -> None:
    if symbol not in settings.symbols:
        raise ValueError(f"Unknown symbol: {symbol}")
    if timeframe not in settings.timeframes:
        raise ValueError(f"Unknown timeframe: {timeframe}")


def _load_partitions(
    directory: Path,
    symbol: str,
    timeframe: str,
) -> pd.DataFrame:
    partition = directory / symbol.replace("/", "") / timeframe
    paths = sorted(partition.glob("*.parquet"))
    if not paths:
        raise FileNotFoundError(
            f"No {timeframe} data found for {symbol} in {partition}."
        )
    return (
        pd.concat([pd.read_parquet(path) for path in paths], ignore_index=True)
        .sort_values("timestamp")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )


def closed_rows(
    frame: pd.DataFrame,
    timeframe: str,
    t: datetime | str | pd.Timestamp | None = None,
) -> tuple[pd.DataFrame, pd.Timestamp]:
    now = pd.Timestamp.now(tz="UTC")
    cutoff = now if t is None else _utc_timestamp(t)
    if cutoff > now:
        raise ValueError("The requested time is in the future.")

    timestamps = pd.to_datetime(frame["timestamp"], utc=True)
    close_times = timestamps + pd.Timedelta(timeframe_to_timedelta(timeframe))
    closed = frame.loc[close_times.le(cutoff)].copy().reset_index(drop=True)
    if closed.empty:
        raise FileNotFoundError("No closed candle is available at the requested time.")
    return closed, cutoff


def load_closed_candles(
    symbol: str,
    timeframe: str,
    t: datetime | str | pd.Timestamp | None = None,
    settings: Settings | None = None,
) -> tuple[pd.DataFrame, pd.Timestamp]:
    settings = settings or get_settings()
    validate_market(symbol, timeframe, settings)
    frame = _load_partitions(settings.paths.cleaned, symbol, timeframe)
    return closed_rows(frame, timeframe, t)


def load_closed_features(
    symbol: str,
    timeframe: str,
    t: datetime | str | pd.Timestamp | None = None,
    settings: Settings | None = None,
) -> tuple[pd.DataFrame, pd.Timestamp]:
    settings = settings or get_settings()
    validate_market(symbol, timeframe, settings)
    frame = _load_partitions(settings.paths.derived, symbol, timeframe)
    return closed_rows(frame, timeframe, t)


def _nullable_float(value: Any) -> float | None:
    return None if pd.isna(value) else float(value)


def _nullable_datetime(value: Any) -> datetime | None:
    if pd.isna(value):
        return None
    return _utc_timestamp(value).to_pydatetime()


def _dataset_version(settings: Settings) -> str:
    manifest_path = settings.paths.cleaned / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Dataset manifest not found: {manifest_path}")
    with manifest_path.open(encoding="utf-8") as manifest_file:
        manifest = json.load(manifest_file)
    dataset_version = manifest.get("dataset_version")
    if not isinstance(dataset_version, str) or not dataset_version:
        raise ValueError(f"Dataset manifest has no dataset_version: {manifest_path}")
    return dataset_version


def build_evidence(
    symbol: str,
    timeframe: str,
    t: datetime | str | pd.Timestamp | None = None,
    settings: Settings | None = None,
) -> EvidencePayload:
    settings = settings or get_settings()
    frame, _ = load_closed_features(symbol, timeframe, t, settings)
    row = frame.iloc[-1]
    candle_duration = pd.Timedelta(timeframe_to_timedelta(timeframe))
    as_of = _utc_timestamp(row["timestamp"]) + candle_duration
    if timeframe == settings.primary_timeframe:
        analog_results = find_analogs(
            symbol,
            timeframe,
            row["timestamp"],
            settings=settings,
        )
        summary = summarize(analog_results, settings)
    else:
        analog_results = pd.DataFrame(columns=["timestamp"])
        summary = {
            "status": "not_available",
            "n": 0,
            "up_share": None,
            "confidence_interval": None,
            "median_forward_return": None,
        }
    confidence_interval = summary["confidence_interval"]
    nearest_timestamps = [
        _utc_timestamp(value).to_pydatetime()
        for value in analog_results["timestamp"]
        .head(settings.dashboard_nearest_analog_count)
        .tolist()
    ]

    zones = zones_at(symbol, timeframe, as_of, settings)
    manifest_version = _dataset_version(settings)
    source = str(row["source"])
    structure = StructurePayload(
        trend_state=str(row["trend_state"]),
        last_high_structure=(
            None
            if pd.isna(row["last_high_structure"])
            else str(row["last_high_structure"])
        ),
        last_low_structure=(
            None
            if pd.isna(row["last_low_structure"])
            else str(row["last_low_structure"])
        ),
        bullish_bos=bool(row["bullish_bos"]),
        bearish_bos=bool(row["bearish_bos"]),
        last_confirmed_pivot_high=PivotPayload(
            price=_nullable_float(row["last_pivot_high_price"]),
            time=_nullable_datetime(row["last_pivot_high_time"]),
        ),
        last_confirmed_pivot_low=PivotPayload(
            price=_nullable_float(row["last_pivot_low_price"]),
            time=_nullable_datetime(row["last_pivot_low_time"]),
        ),
    )

    analog_payload = AnalogsPayload(
        n=int(summary["n"]),
        up_share=summary["up_share"],
        ci_low=None if confidence_interval is None else confidence_interval[0],
        ci_high=None if confidence_interval is None else confidence_interval[1],
        median_forward_return=summary["median_forward_return"],
        status=str(summary["status"]),
        nearest_analog_timestamps=nearest_timestamps,
    )

    return EvidencePayload(
        schema_version=settings.evidence_schema_version,
        symbol=symbol,
        timeframe=timeframe,
        as_of=as_of.to_pydatetime(),
        generated_at=datetime.now(timezone.utc),
        source=source,
        dataset_version=manifest_version,
        latest_candle=CandlePayload(
            timestamp=_utc_timestamp(row["timestamp"]).to_pydatetime(),
            open=float(row["open"]),
            high=float(row["high"]),
            low=float(row["low"]),
            close=float(row["close"]),
            volume=float(row["volume"]),
        ),
        indicators=IndicatorPayload(
            ema_20=_nullable_float(row.get("ema_20")),
            ema_50=_nullable_float(row.get("ema_50")),
            rsi_14=_nullable_float(row.get("rsi_14")),
            atr_14=_nullable_float(row.get("atr_14")),
            bollinger_upper=_nullable_float(row.get("bollinger_upper")),
            bollinger_middle=_nullable_float(row.get("bollinger_middle")),
            bollinger_lower=_nullable_float(row.get("bollinger_lower")),
            percent_b=_nullable_float(row.get("bollinger_percent_b")),
            bandwidth=_nullable_float(row.get("bollinger_bandwidth")),
        ),
        structure=structure,
        levels=LevelsPayload(
            previous_week_high=_nullable_float(row.get("previous_week_high")),
            previous_week_low=_nullable_float(row.get("previous_week_low")),
            previous_week_close=_nullable_float(row.get("previous_week_close")),
            close_to_previous_week_high_atr=_nullable_float(
                row.get("close_to_previous_week_high_atr")
            ),
            close_to_previous_week_low_atr=_nullable_float(
                row.get("close_to_previous_week_low_atr")
            ),
            close_to_previous_week_close_atr=_nullable_float(
                row.get("close_to_previous_week_close_atr")
            ),
        ),
        imbalance={
            direction: FvgPayload(
                lower=_nullable_float(row.get(f"{direction}_fvg_lower")),
                upper=_nullable_float(row.get(f"{direction}_fvg_upper")),
                status=(
                    None
                    if pd.isna(row.get(f"{direction}_fvg_status"))
                    else str(row[f"{direction}_fvg_status"])
                ),
                time=_nullable_datetime(row.get(f"{direction}_fvg_time")),
            )
            for direction in ("bullish", "bearish")
        },
        liquidity=LiquidityPayload(
            equal_highs=bool(row["equal_highs"]),
            equal_highs_level=_nullable_float(row.get("equal_highs_level")),
            equal_highs_pivot_count=(
                None
                if pd.isna(row.get("equal_highs_pivot_count"))
                else int(row["equal_highs_pivot_count"])
            ),
            equal_lows=bool(row["equal_lows"]),
            equal_lows_level=_nullable_float(row.get("equal_lows_level")),
            equal_lows_pivot_count=(
                None
                if pd.isna(row.get("equal_lows_pivot_count"))
                else int(row["equal_lows_pivot_count"])
            ),
        ),
        zones=[ZonePayload.model_validate(zone) for zone in zones],
        analogs=analog_payload,
        data_quality=DataQualityPayload(
            is_warmup=bool(row["is_warmup"]),
            gap_in_lookback=bool(row["gap_in_lookback"]),
        ),
        models=None,
        disclaimer=EDUCATIONAL_DISCLAIMER,
    )
