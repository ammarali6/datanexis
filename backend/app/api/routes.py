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
from app.schemas.explainer import EvidenceExplanationPayload
from app.schemas.model import ModelPredictionPayload, ModelValidationPayload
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
from app.services.narration.explainer import explain_evidence
from app.services.features.zones import zones_at
from ml.features import ML_FEATURE_COLUMNS, build_ml_features
from ml.registry import ModelArtifactError
from ml.sequences import build_latest_sequence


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


@router.get("/explain", response_model=EvidenceExplanationPayload)
def explain(
    request: Request,
    symbol: str,
    timeframe: str,
    t: datetime | None = None,
) -> EvidenceExplanationPayload:
    settings = _settings(request)
    _validate_pair(settings, symbol, timeframe)
    try:
        payload = build_evidence(symbol, timeframe, t, settings)
        return explain_evidence(payload)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/model/predict", response_model=ModelPredictionPayload)
def model_predict(
    request: Request,
    symbol: str,
    timeframe: str,
    family: str = Query(default="gru_ensemble"),
    t: datetime | None = None,
) -> ModelPredictionPayload:
    settings = _settings(request)
    _validate_pair(settings, symbol, timeframe)
    if timeframe != settings.primary_timeframe:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Model predictions require the {settings.primary_timeframe} "
                "timeframe."
            ),
        )
    try:
        model = request.app.state.model_registry.load(symbol, family)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except ModelArtifactError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    try:
        frame, _ = load_closed_features(symbol, timeframe, t, settings)
        row = frame.iloc[-1]
        if family == "gru_ensemble":
            model_features = build_latest_sequence(frame, settings=settings)
        else:
            features = build_ml_features(frame, settings)
            model_features = features.loc[
                [features.index[-1]],
                list(ML_FEATURE_COLUMNS),
            ].astype("float64")
        probabilities = model.predict_proba(model_features)
        if probabilities.shape != (1,):
            raise ModelArtifactError(
                "Model must return exactly one probability for the latest candle."
            )
        drivers = model.explain(model_features)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except KeyError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Stored feature data is missing required field: {exc.args[0]}",
        ) from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except ModelArtifactError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc

    as_of = _as_of_for_frame(frame, timeframe)
    return ModelPredictionPayload(
        symbol=symbol,
        timeframe=timeframe,
        as_of=as_of.to_pydatetime(),
        label_horizon_candles=settings.label_horizon_candles,
        model_family=family,
        model_version=model.metadata.version,
        dataset_version=model.metadata.dataset_version,
        probability_up=float(probabilities[0]),
        calibration_note=model.metadata.calibration_note,
        feature_driver_evidence=[
            {
                "feature": driver.feature,
                "impact": driver.impact,
                "scale": driver.scale,
            }
            for driver in drivers
        ],
    )


@router.get("/model/validation", response_model=ModelValidationPayload)
def model_validation(
    request: Request,
    symbol: str,
) -> ModelValidationPayload:
    settings = _settings(request)
    if symbol not in settings.symbols:
        raise HTTPException(status_code=404, detail=f"Unknown symbol: {symbol}")
    try:
        report = request.app.state.model_registry.validation_report(symbol)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ModelArtifactError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return ModelValidationPayload.model_validate(report)
