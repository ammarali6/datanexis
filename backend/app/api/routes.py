from datetime import datetime, timezone
from typing import Any, Literal

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import Settings
from app.schemas.evidence import (
    AnalogsPayload,
    AnalogsResponsePayload,
    AnalogRecordPayload,
    EvidencePayload,
    FractalAnalogPathPointPayload,
    FractalAnalogRecordPayload,
    FractalPathGroupPayload,
    FractalsResponsePayload,
    HealthPayload,
    RowsPayload,
    SymbolsPayload,
    SymbolAvailabilityPayload,
    SymbolsAvailabilityPayload,
    TimeframeAvailabilityPayload,
    ZonesResponsePayload,
    ZonePayload,
)
from app.schemas.explainer import EvidenceExplanationPayload
from app.schemas.model import ModelPredictionPayload, ModelValidationPayload
from app.schemas.ohlcv import timeframe_to_timedelta
from app.schemas.statistics import DailyStatisticsPayload
from app.schemas.levels import (
    KeyLevelsPayload,
    ProfileReactionsPayload,
    VolumeProfilePayload,
)
from app.schemas.bias import BiasCheckPayload, DailyBiasPayload
from app.schemas.indicators import (
    IndicatorExplanationPayload,
    IndicatorExplanationRequest,
    IndicatorRegistryPayload,
    IndicatorSeriesPayload,
    IndicatorSeriesRequest,
)
from app.services.analogs.retrieval import find_analogs
from app.services.analogs.uncertainty import summarize
from app.services.fractals import (
    FRACTAL_LABEL,
    FRACTAL_METHOD,
    find_fractals_in_data,
    summarize_fractal_paths,
)
from app.services.evidence_service import (
    build_evidence,
    validate_market,
)
from app.services.statistics import build_daily_statistics
from app.services.bias import build_bias_check, build_daily_bias
from app.services.key_levels import build_key_levels
from app.services.volume_profile import build_volume_profile
from app.services.profile_reactions import build_profile_reactions
from app.services.indicator_api import REGISTRY as INDICATOR_REGISTRY
from app.services.indicator_api import build_indicator_explanation, build_indicator_series
from app.services.history import (
    analysis_candle_bounds,
    dataset_version,
    load_analysis_candles,
    load_analysis_features,
)
from app.services.narration.explainer import explain_evidence
from app.services.features.zones import zones_at
from app.services.supabase_auth import (
    InvalidSupabaseToken,
    SupabaseJWKSUnavailable,
    SupabaseUser,
)
from ml.features import ML_FEATURE_COLUMNS, build_ml_features
from ml.registry import ModelArtifactError
from ml.sequences import build_latest_sequence


router = APIRouter()
bearer_scheme = HTTPBearer(auto_error=False)


def _settings(request: Request) -> Settings:
    return request.app.state.settings


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> SupabaseUser:
    if credentials is None or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=401,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    verifier = request.app.state.supabase_jwt_verifier
    if verifier is None:
        raise HTTPException(
            status_code=503,
            detail="Supabase authentication is not configured on this API.",
        )
    try:
        return verifier.verify(credentials.credentials)
    except InvalidSupabaseToken as exc:
        raise HTTPException(
            status_code=401,
            detail="Bearer token is invalid or expired.",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    except SupabaseJWKSUnavailable as exc:
        raise HTTPException(
            status_code=503,
            detail="Supabase signing keys are temporarily unavailable.",
        ) from exc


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


@router.get(
    "/symbols/availability",
    response_model=SymbolsAvailabilityPayload,
)
def symbols_availability(request: Request) -> SymbolsAvailabilityPayload:
    settings = _settings(request)
    symbol_availability: list[SymbolAvailabilityPayload] = []
    for symbol in settings.symbols:
        timeframe_availability: list[TimeframeAvailabilityPayload] = []
        for timeframe in settings.timeframes:
            earliest, latest, _ = analysis_candle_bounds(
                symbol,
                timeframe,
                settings,
            )
            available = earliest is not None and latest is not None
            timeframe_availability.append(
                TimeframeAvailabilityPayload(
                    timeframe=timeframe,
                    available=available,
                    earliest_closed_at=earliest,
                    latest_closed_at=latest,
                )
            )
        symbol_availability.append(
            SymbolAvailabilityPayload(
                symbol=symbol,
                available_timeframes=[
                    item.timeframe
                    for item in timeframe_availability
                    if item.available
                ],
                timeframes=timeframe_availability,
            )
        )

    try:
        version = dataset_version(settings)
    except (FileNotFoundError, ValueError):
        version = None
    history_cutoff = pd.Timestamp(settings.val_end, tz="UTC") + pd.Timedelta(days=1)
    return SymbolsAvailabilityPayload(
        dataset_version=version,
        history_cutoff=history_cutoff,
        symbols=symbol_availability,
    )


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
        frame, _, _ = load_analysis_candles(
            symbol, timeframe, _cutoff(end), settings
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=f"No {timeframe} candle history is available for {symbol} at the requested cutoff.",
        ) from exc
    frame = frame.tail(limit)
    as_of = _as_of_for_frame(frame, timeframe)
    return RowsPayload(
        symbol=symbol,
        timeframe=timeframe,
        as_of=as_of.to_pydatetime(),
        rows=_row_dicts(frame),
    )


@router.get("/statistics/daily", response_model=DailyStatisticsPayload)
def daily_statistics(
    request: Request,
    symbol: str,
    t: datetime | None = None,
    min_volatility_pct: float | None = Query(default=None, ge=0),
    max_volatility_pct: float | None = Query(default=None, ge=0),
    target_atr: float = Query(default=1.0, gt=0, le=5),
) -> DailyStatisticsPayload:
    settings = _settings(request)
    if symbol not in settings.symbols:
        raise HTTPException(status_code=404, detail=f"Unknown symbol: {symbol}")
    try:
        return build_daily_statistics(
            symbol,
            t,
            min_volatility_pct=min_volatility_pct,
            max_volatility_pct=max_volatility_pct,
            target_atr=target_atr,
            settings=settings,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=f"No daily-statistics history is available for {symbol} at the requested cutoff.",
        ) from exc


@router.get("/bias/daily", response_model=DailyBiasPayload)
def daily_bias(
    request: Request,
    symbol: str,
    t: datetime | None = None,
) -> DailyBiasPayload:
    settings = _settings(request)
    if symbol not in settings.symbols:
        raise HTTPException(status_code=404, detail=f"Unknown symbol: {symbol}")
    try:
        return build_daily_bias(symbol, t, settings=settings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/bias/check", response_model=BiasCheckPayload)
def bias_check(
    request: Request,
    symbol: str,
    direction: Literal["long", "short"],
    entered_at: datetime,
    entry_price: float = Query(gt=0),
    target_atr: float = Query(default=1.0, gt=0, le=5),
    invalidation_atr: float = Query(default=1.0, gt=0, le=5),
    horizon: int = Query(default=24, ge=1, le=168),
) -> BiasCheckPayload:
    settings = _settings(request)
    if symbol not in settings.symbols:
        raise HTTPException(status_code=404, detail=f"Unknown symbol: {symbol}")
    try:
        return build_bias_check(
            symbol,
            direction,
            entered_at,
            entry_price,
            target_atr=target_atr,
            invalidation_atr=invalidation_atr,
            horizon=horizon,
            settings=settings,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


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
        frame, _, _ = load_analysis_features(
            symbol, timeframe, _cutoff(end), settings
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(
            status_code=404,
            detail=f"No {timeframe} precomputed feature data is available for {symbol} at the requested cutoff.",
        ) from exc
    frame = frame.tail(limit)
    as_of = _as_of_for_frame(frame, timeframe)
    return RowsPayload(
        symbol=symbol,
        timeframe=timeframe,
        as_of=as_of.to_pydatetime(),
        rows=_row_dicts(frame),
    )


@router.get("/indicators", response_model=IndicatorRegistryPayload)
def get_indicators() -> IndicatorRegistryPayload:
    return INDICATOR_REGISTRY.model_copy(deep=True)


@router.post("/indicators/series", response_model=IndicatorSeriesPayload)
def indicator_series(
    request: Request,
    payload: IndicatorSeriesRequest,
) -> IndicatorSeriesPayload:
    settings = _settings(request)
    _validate_pair(settings, payload.symbol, payload.timeframe)
    if payload.limit > settings.api_max_rows:
        raise HTTPException(
            status_code=422,
            detail=f"limit must be between 1 and {settings.api_max_rows}.",
        )
    try:
        return build_indicator_series(payload, settings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.post("/explain/indicators", response_model=IndicatorExplanationPayload)
def explain_indicators(
    request: Request,
    payload: IndicatorExplanationRequest,
    _user: SupabaseUser = Depends(get_current_user),
) -> IndicatorExplanationPayload:
    settings = _settings(request)
    _validate_pair(settings, payload.symbol, payload.timeframe)
    try:
        return build_indicator_explanation(payload, settings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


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
        frame, _, _ = load_analysis_features(symbol, timeframe, _cutoff(t), settings)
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


@router.get("/levels/key", response_model=KeyLevelsPayload)
def get_key_levels(
    request: Request,
    symbol: str,
    t: datetime | None = None,
    include_optional_fibonacci: bool = False,
) -> KeyLevelsPayload:
    settings = _settings(request)
    if symbol not in settings.symbols:
        raise HTTPException(status_code=404, detail=f"Unknown symbol: {symbol}")
    try:
        return build_key_levels(
            symbol,
            t,
            include_optional_fibonacci=include_optional_fibonacci,
            settings=settings,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/levels/profile", response_model=VolumeProfilePayload)
def get_volume_profile(
    request: Request,
    symbol: str,
    timeframe: str,
    t: datetime | None = None,
    lookback_days: int = Query(default=30, ge=7, le=365),
    bin_count: int = Query(default=48, ge=12, le=200),
    value_area_fraction: float = Query(default=0.70, ge=0.5, le=0.9),
) -> VolumeProfilePayload:
    settings = _settings(request)
    if symbol not in settings.symbols:
        raise HTTPException(status_code=404, detail=f"Unknown symbol: {symbol}")
    try:
        return build_volume_profile(
            symbol,
            timeframe,
            t,
            lookback_days=lookback_days,
            bin_count=bin_count,
            value_area_fraction=value_area_fraction,
            settings=settings,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/levels/profile/reactions", response_model=ProfileReactionsPayload)
def get_profile_reactions(
    request: Request,
    symbol: str,
    timeframe: str,
    t: datetime | None = None,
    lookback_days: int = Query(default=30, ge=7, le=365),
    bin_count: int = Query(default=48, ge=12, le=200),
    value_area_fraction: float = Query(default=0.70, ge=0.5, le=0.9),
) -> ProfileReactionsPayload:
    settings = _settings(request)
    if symbol not in settings.symbols:
        raise HTTPException(status_code=404, detail=f"Unknown symbol: {symbol}")
    try:
        return build_profile_reactions(
            symbol,
            timeframe,
            t,
            lookback_days=lookback_days,
            bin_count=bin_count,
            value_area_fraction=value_area_fraction,
            settings=settings,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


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
        frame, _, _ = load_analysis_features(symbol, timeframe, _cutoff(t), settings)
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


@router.get("/fractals", response_model=FractalsResponsePayload)
def get_fractals(
    request: Request,
    symbol: str,
    timeframe: str,
    t: datetime | None = None,
) -> FractalsResponsePayload:
    settings = _settings(request)
    _validate_pair(settings, symbol, timeframe)
    if timeframe != settings.primary_timeframe:
        raise HTTPException(
            status_code=422,
            detail=f"Fractal paths are available only on {settings.primary_timeframe}.",
        )
    try:
        frame, _, _ = load_analysis_features(
            symbol, timeframe, _cutoff(t), settings
        )
        row = frame.iloc[-1]
        result = find_fractals_in_data(
            frame,
            row["timestamp"],
            settings=settings,
        )
        selected_dataset_version = dataset_version(settings)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc

    summary = summarize(result.analogs, settings)
    interval = summary["confidence_interval"]
    summary_payload = AnalogsPayload(
        n=summary["n"],
        up_share=summary["up_share"],
        ci_low=None if interval is None else interval[0],
        ci_high=None if interval is None else interval[1],
        median_forward_return=summary["median_forward_return"],
        status=summary["status"],
        nearest_analog_timestamps=[
            pd.Timestamp(value).to_pydatetime()
            for value in result.analogs["timestamp"].head(
                settings.dashboard_nearest_analog_count
            ).tolist()
        ],
    )
    if not result.analogs.empty:
        assert result.query_close is not None
        assert result.query_atr is not None
    analog_records: list[FractalAnalogRecordPayload] = []
    for record in result.analogs.to_dict(orient="records"):
        atr_path = record["path_atr"]
        path = [
            FractalAnalogPathPointPayload(
                step=step,
                timestamp=(
                    result.as_of + step * pd.Timedelta(result.duration)
                ).to_pydatetime(),
                atr_multiple=float(atr_multiple),
                price=float(
                    result.query_close + atr_multiple * result.query_atr
                ),
            )
            for step, atr_multiple in enumerate(atr_path)
        ]
        analog_records.append(
            FractalAnalogRecordPayload(
                timestamp=pd.Timestamp(record["timestamp"]).to_pydatetime(),
                distance=float(record["distance"]),
                forward_return=float(record["forward_return"]),
                outcome=str(record["outcome"]),
                is_up=bool(record["is_up"]),
                path=path,
            )
        )

    outcome_groups = [
        FractalPathGroupPayload(**group)
        for group in summarize_fractal_paths(result, settings)
    ]
    return FractalsResponsePayload(
        schema_version=settings.evidence_schema_version,
        dataset_version=selected_dataset_version,
        symbol=symbol,
        timeframe=timeframe,
        as_of=result.as_of.to_pydatetime(),
        method=FRACTAL_METHOD,
        window_candles=result.window_candles,
        horizon_candles=result.horizon_candles,
        status=summary["status"],
        summary=summary_payload,
        analogs=analog_records,
        outcome_groups=outcome_groups,
        label=FRACTAL_LABEL,
        unavailable_reason=result.unavailable_reason,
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
    include_context: bool = Query(default=True),
    _user: SupabaseUser = Depends(get_current_user),
) -> EvidenceExplanationPayload:
    settings = _settings(request)
    _validate_pair(settings, symbol, timeframe)
    try:
        payload = build_evidence(symbol, timeframe, t, settings)
        context: dict[str, Any] = {}
        if include_context and timeframe == "1h":
            context = {
                "statistics": build_daily_statistics(symbol, t, settings=settings),
                "levels": build_key_levels(symbol, t, settings=settings),
                "bias": build_daily_bias(symbol, t, settings=settings),
            }
        return explain_evidence(payload, **context)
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
    _user: SupabaseUser = Depends(get_current_user),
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
        frame, _, _ = load_analysis_features(symbol, timeframe, t, settings)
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
    _user: SupabaseUser = Depends(get_current_user),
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
