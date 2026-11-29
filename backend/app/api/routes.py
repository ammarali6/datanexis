from datetime import datetime, timezone
from typing import Any

import numpy as np
import pandas as pd
from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder

from app.core.config import Settings
from app.schemas.evidence import (
    AnalogsPayload,
    AnalogsResponsePayload,
    AnalogRecordPayload,
    EvidencePayload,
    HealthPayload,
    RowsPayload,
    SymbolsPayload,
    ZonesResponsePayload,
    ZonePayload,
)
from app.schemas.ohlcv import timeframe_to_timedelta
from app.services.analogs.retrieval import find_analogs
from app.services.analogs.uncertainty import summarize
from app.services.evidence_service import (
    build_evidence,
    closed_rows,
    load_closed_candles,
    load_closed_features,
    validate_market,
)
from app.services.features.zones import zones_at


router = APIRouter()


def _settings(request: Request) -> Settings:
    return request.app.state.settings


def _validate_pair(settings: Settings, symbol: str, timeframe: str) -> None:
    try:
        validate_market(symbol, timeframe, settings)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


def _as_of_for_frame(
    frame: pd.DataFrame,
    timeframe: str,
) -> pd.Timestamp:
    return pd.Timestamp(frame.iloc[-1]["timestamp"]) + pd.Timedelta(
        timeframe_to_timedelta(timeframe)
    )


def _row_dicts(frame: pd.DataFrame) -> list[dict[str, Any]]:
    records: list[dict[str, Any]] = []
    for row in frame.to_dict(orient="records"):
        normalized: dict[str, Any] = {}
        for key, value in row.items():
            if value is None or pd.isna(value):
                normalized[key] = None
            elif isinstance(value, pd.Timestamp):
                normalized[key] = value.to_pydatetime()
            elif isinstance(value, np.generic):
                normalized[key] = value.item()
            else:
                normalized[key] = value
        records.append(jsonable_encoder(normalized))
    return records


def _cutoff(value: datetime | None) -> datetime:
    if value is None:
        return datetime.now(timezone.utc)
    return value


@router.get("/health", response_model=HealthPayload)
def health() -> HealthPayload:
    return HealthPayload(status="ok")


@router.get("/symbols", response_model=SymbolsPayload)
def symbols(request: Request) -> SymbolsPayload:
    settings = _settings(request)
    return SymbolsPayload(symbols=settings.symbols, timeframes=settings.timeframes)


@router.get("/candles", response_model=RowsPayload)
def candles(
    request: Request,
    symbol: str,
    timeframe: str,
    limit: int | None = Query(default=None),
    end: datetime | None = None,
) -> RowsPayload:
    settings = _settings(request)
    _validate_pair(settings, symbol, timeframe)
    limit = settings.api_default_rows if limit is None else limit
    if limit < settings.api_min_rows or limit > settings.api_max_rows:
        raise HTTPException(
            status_code=422,
            detail=(
                f"limit must be between {settings.api_min_rows} "
                f"and {settings.api_max_rows}."
            ),
        )
    try:
        frame, _ = load_closed_candles(
            symbol, timeframe, _cutoff(end), settings
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    frame = frame.tail(limit)
    as_of = _as_of_for_frame(frame, timeframe)
    return RowsPayload(
        symbol=symbol,
        timeframe=timeframe,
        as_of=as_of.to_pydatetime(),
        rows=_row_dicts(frame),
    )


@router.get("/features", response_model=RowsPayload)
def features(
    request: Request,
    symbol: str,
    timeframe: str,
    limit: int | None = Query(default=None),
    end: datetime | None = None,
) -> RowsPayload:
    settings = _settings(request)
    _validate_pair(settings, symbol, timeframe)
    limit = settings.api_default_rows if limit is None else limit
    if limit < settings.api_min_rows or limit > settings.api_max_rows:
        raise HTTPException(
            status_code=422,
            detail=(
                f"limit must be between {settings.api_min_rows} "
                f"and {settings.api_max_rows}."
            ),
        )
    try:
        frame, _ = load_closed_features(
            symbol, timeframe, _cutoff(end), settings
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    frame = frame.tail(limit)
    as_of = _as_of_for_frame(frame, timeframe)
    return RowsPayload(
        symbol=symbol,
        timeframe=timeframe,
        as_of=as_of.to_pydatetime(),
        rows=_row_dicts(frame),
    )


@router.get("/zones", response_model=ZonesResponsePayload)
def get_zones(
    request: Request,
    symbol: str,
    timeframe: str,
    t: datetime | None = None,
) -> ZonesResponsePayload:
    settings = _settings(request)
    _validate_pair(settings, symbol, timeframe)
    try:
        frame, _ = load_closed_features(symbol, timeframe, _cutoff(t), settings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    as_of = _as_of_for_frame(frame, timeframe)
    zones = zones_at(symbol, timeframe, as_of, settings)
    return ZonesResponsePayload(
        symbol=symbol,
        timeframe=timeframe,
        as_of=as_of.to_pydatetime(),
        zones=[ZonePayload.model_validate(zone) for zone in zones],
    )


@router.get("/analogs", response_model=AnalogsResponsePayload)
def get_analogs(
    request: Request,
    symbol: str,
    timeframe: str,
    t: datetime | None = None,
) -> AnalogsResponsePayload:
    settings = _settings(request)
    _validate_pair(settings, symbol, timeframe)
    try:
        frame, _ = load_closed_features(symbol, timeframe, _cutoff(t), settings)
        row = frame.iloc[-1]
        as_of = _as_of_for_frame(frame, timeframe)
        results = find_analogs(
            symbol,
            timeframe,
            row["timestamp"],
            settings=settings,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    summary = summarize(results, settings)
    interval = summary["confidence_interval"]
    analog_summary = AnalogsPayload(
        n=summary["n"],
        up_share=summary["up_share"],
        ci_low=None if interval is None else interval[0],
        ci_high=None if interval is None else interval[1],
        median_forward_return=summary["median_forward_return"],
        status=summary["status"],
        nearest_analog_timestamps=[
            pd.Timestamp(value).to_pydatetime()
            for value in results["timestamp"].head(
                settings.dashboard_nearest_analog_count
            ).tolist()
        ],
    )
    records = [
        AnalogRecordPayload(
            timestamp=pd.Timestamp(record["timestamp"]).to_pydatetime(),
            distance=float(record["distance"]),
            forward_return=float(record["forward_return"]),
            outcome=str(record["outcome"]),
            is_up=bool(record["is_up"]),
        )
        for record in results.to_dict(orient="records")
    ]
    return AnalogsResponsePayload(
        symbol=symbol,
        timeframe=timeframe,
        as_of=as_of.to_pydatetime(),
        summary=analog_summary,
        analogs=records,
    )


@router.get("/evidence", response_model=EvidencePayload)
def evidence(
    request: Request,
    symbol: str,
    timeframe: str,
    t: datetime | None = None,
) -> EvidencePayload:
    settings = _settings(request)
    _validate_pair(settings, symbol, timeframe)
    try:
        return build_evidence(symbol, timeframe, t, settings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
