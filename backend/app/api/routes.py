from datetime import datetime, timezone
from typing import Any, Literal

import numpy as np
import pandas as pd
from fastapi import APIRouter, Depends, Header, HTTPException, Path as ApiPath, Query, Request
from fastapi.encoders import jsonable_encoder
from fastapi.responses import Response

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
    ZonesResponsePayload,
    ZonePayload,
)
from app.schemas.explainer import EvidenceExplanationPayload
from app.schemas.auth import (
    AdminCreateUserPayload,
    BootstrapAdminPayload,
    CredentialsPayload,
    DataCategory,
    DeleteAccountPayload,
    RefreshPayload,
    TokenPayload,
    UserDataItemPayload,
    UserDataListPayload,
    UserDataPayload,
    UserPayload,
)
from app.schemas.model import ModelPredictionPayload, ModelValidationPayload
from app.schemas.ohlcv import timeframe_to_timedelta
from app.schemas.statistics import DailyStatisticsPayload
from app.schemas.levels import KeyLevelsPayload, VolumeProfilePayload
from app.schemas.bias import BiasCheckPayload, DailyBiasPayload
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
    closed_rows,
    load_closed_candles,
    load_closed_features,
    validate_market,
)
from app.services.statistics import build_daily_statistics
from app.services.bias import build_bias_check, build_daily_bias
from app.services.key_levels import build_key_levels
from app.services.volume_profile import build_volume_profile
from app.services.history import dataset_version, load_analysis_features
from app.services.narration.explainer import explain_evidence
from app.services.features.zones import zones_at
from app.services.authentication import (
    AuthenticatedUser,
    AuthenticationService,
    BootstrapComplete,
    BootstrapForbidden,
    BootstrapUnavailable,
    InvalidCredentials,
    InvalidRefreshToken,
    InvalidUserData,
    LastAdministrator,
    LoginThrottled,
    UserAlreadyExists,
    UserNotFound,
)
from ml.features import ML_FEATURE_COLUMNS, build_ml_features
from ml.registry import ModelArtifactError
from ml.sequences import build_latest_sequence


router = APIRouter()


def _settings(request: Request) -> Settings:
    return request.app.state.settings


def _auth_service(request: Request) -> AuthenticationService:
    return request.app.state.auth_service


def _current_user(
    request: Request,
    authorization: str | None = Header(default=None),
) -> AuthenticatedUser:
    scheme, separator, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not separator or not token.strip():
        raise HTTPException(
            status_code=401,
            detail="Authentication required.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        return _auth_service(request).authenticate(token.strip())
    except InvalidCredentials as exc:
        raise HTTPException(
            status_code=401,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc


def _admin_user(user: AuthenticatedUser = Depends(_current_user)) -> AuthenticatedUser:
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Administrator access required.")
    return user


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


@router.post("/auth/bootstrap", response_model=UserPayload, status_code=201)
def bootstrap_admin(
    request: Request,
    payload: BootstrapAdminPayload,
) -> UserPayload:
    try:
        user = _auth_service(request).bootstrap_admin(
            payload.bootstrap_token,
            payload.username,
            payload.password,
        )
    except BootstrapUnavailable as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except BootstrapForbidden as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except BootstrapComplete as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return UserPayload(id=user.id, username=user.username, role=user.role)


@router.post("/auth/admin/users", response_model=UserPayload, status_code=201)
def admin_create_user(
    request: Request,
    payload: AdminCreateUserPayload,
    _admin: AuthenticatedUser = Depends(_admin_user),
) -> UserPayload:
    try:
        user = _auth_service(request).create_user(payload.username, payload.password)
    except UserAlreadyExists as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return UserPayload(id=user.id, username=user.username, role=user.role)


@router.post("/auth/login", response_model=TokenPayload)
def login(request: Request, payload: CredentialsPayload) -> TokenPayload:
    remote_address = request.client.host if request.client is not None else "unknown"
    try:
        tokens = _auth_service(request).login(
            payload.username,
            payload.password,
            remote_address,
        )
    except LoginThrottled as exc:
        raise HTTPException(status_code=429, detail=str(exc)) from exc
    except InvalidCredentials as exc:
        raise HTTPException(
            status_code=401,
            detail=str(exc),
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc
    return TokenPayload.model_validate(tokens)


@router.post("/auth/refresh", response_model=TokenPayload)
def refresh_tokens(
    request: Request,
    payload: RefreshPayload,
) -> TokenPayload:
    try:
        tokens = _auth_service(request).refresh(payload.refresh_token)
    except InvalidRefreshToken as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    return TokenPayload.model_validate(tokens)


@router.post("/auth/logout", status_code=204)
def logout(
    request: Request,
    user: AuthenticatedUser = Depends(_current_user),
) -> Response:
    _auth_service(request).logout(user.session_id)
    return Response(status_code=204)


@router.get("/auth/me", response_model=UserPayload)
def current_account(
    request: Request,
    current: AuthenticatedUser = Depends(_current_user),
) -> UserPayload:
    try:
        user = _auth_service(request).get_user(current.id)
    except UserNotFound as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    return UserPayload(id=user.id, username=user.username, role=user.role)


@router.get("/account/export")
def export_account(
    request: Request,
    user: AuthenticatedUser = Depends(_current_user),
) -> dict[str, Any]:
    try:
        return _auth_service(request).export_user_data(user.id)
    except UserNotFound as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc


@router.delete("/auth/me", status_code=204)
def delete_account(
    request: Request,
    payload: DeleteAccountPayload,
    user: AuthenticatedUser = Depends(_current_user),
) -> Response:
    try:
        _auth_service(request).delete_account(user.id, payload.password)
    except InvalidCredentials as exc:
        raise HTTPException(status_code=401, detail=str(exc)) from exc
    except LastAdministrator as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except UserNotFound as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    return Response(status_code=204)


@router.get("/account/data/{category}", response_model=UserDataListPayload)
def list_account_data(
    request: Request,
    category: DataCategory,
    user: AuthenticatedUser = Depends(_current_user),
) -> UserDataListPayload:
    items = _auth_service(request).list_user_data(user.id, category)
    return UserDataListPayload.model_validate({"category": category, "items": items})


@router.put(
    "/account/data/{category}/{item_id}",
    response_model=UserDataItemPayload,
)
def save_account_data(
    request: Request,
    category: DataCategory,
    item_id: str = ApiPath(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9._:-]+$"),
    payload: UserDataPayload = ...,
    user: AuthenticatedUser = Depends(_current_user),
) -> UserDataItemPayload:
    try:
        _auth_service(request).save_user_data(
            user.id,
            category,
            item_id,
            payload.data,
        )
    except InvalidUserData as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return UserDataItemPayload(item_id=item_id, data=payload.data)


@router.delete("/account/data/{category}/{item_id}", status_code=204)
def delete_account_data(
    request: Request,
    category: DataCategory,
    item_id: str = ApiPath(min_length=1, max_length=128, pattern=r"^[A-Za-z0-9._:-]+$"),
    user: AuthenticatedUser = Depends(_current_user),
) -> Response:
    removed = _auth_service(request).delete_user_data(user.id, category, item_id)
    if not removed:
        raise HTTPException(status_code=404, detail="Account data item not found.")
    return Response(status_code=204)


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
        raise HTTPException(status_code=404, detail=str(exc)) from exc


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
