import math

import pandas as pd

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.schemas.ohlcv import enforce_schema, timeframe_to_timedelta
from app.services.features.candles import add_candle_geometry
from app.services.features.imbalance import add_imbalance_features
from app.services.features.indicators import add_indicators
from app.services.features.levels import add_previous_week_levels
from app.services.features.pivots import add_pivots
from app.services.features.structure import add_market_structure
from app.services.features.zones import add_support_resistance_zones
from app.services.validation.cleaner import load_cleaned


logger = get_logger(__name__)


def _zone_expiry_candles(timeframe: str, settings: Settings) -> int:
    reference_duration = timeframe_to_timedelta(settings.primary_timeframe)
    candle_duration = timeframe_to_timedelta(timeframe)
    expiry_duration = settings.zone_expiry_candles * reference_duration
    return math.ceil(expiry_duration / candle_duration)


def compute_features(
    df: pd.DataFrame,
    timeframe: str,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    data = (
        enforce_schema(df)
        .sort_values("timestamp", kind="stable")
        .reset_index(drop=True)
    )
    periods = settings.indicator_periods
    candle_duration = timeframe_to_timedelta(timeframe)

    features = add_indicators(data, periods)
    features = add_candle_geometry(features)
    features, pivots = add_pivots(
        features,
        settings.pivot_window,
        candle_duration,
    )
    features = add_market_structure(features, pivots, candle_duration)
    features = add_previous_week_levels(features, f"atr_{periods.atr}")
    features = add_imbalance_features(
        features,
        pivots,
        candle_duration,
        f"atr_{periods.atr}",
        settings.fvg_candles,
        settings.fvg_min_atr,
        settings.equal_level_atr,
        settings.equal_level_min_pivots,
    )
    features = add_support_resistance_zones(
        features,
        pivots,
        candle_duration,
        f"atr_{periods.atr}",
        settings.zone_atr_multiplier,
        settings.zone_boundary_atr_multiplier,
        settings.zone_min_touches,
        _zone_expiry_candles(timeframe, settings),
        settings.zone_distance_cap_atr,
    )

    gap_before = features["timestamp"].diff().gt(pd.Timedelta(candle_duration))
    features["gap_in_lookback"] = (
        gap_before.astype("int8")
        .rolling(
            window=settings.gap_lookback_candles,
            min_periods=1,
        )
        .max()
        .astype(bool)
    )
    features["is_warmup"] = pd.Series(
        range(len(features)),
        index=features.index,
    ).lt(settings.warmup_candles)

    return features


def save_derived(
    df: pd.DataFrame,
    settings: Settings | None = None,
    overwrite: bool = False,
) -> None:
    settings = settings or get_settings()
    if df.empty:
        return

    data = df.copy()
    data["_month"] = data["timestamp"].dt.strftime("%Y-%m")
    pending: list[tuple[pd.DataFrame, object]] = []
    for (symbol, timeframe, _month), monthly_data in data.groupby(
        ["symbol", "timeframe", "_month"],
        sort=True,
    ):
        partition = (
            settings.paths.derived / str(symbol).replace("/", "") / str(timeframe)
        )
        file_path = partition / f"{_month}.parquet"
        if file_path.exists() and not overwrite:
            raise FileExistsError(
                f"Refusing to overwrite existing derived data: {file_path}"
            )
        pending.append((monthly_data.drop(columns="_month"), file_path))

    for monthly_data, file_path in pending:
        file_path.parent.mkdir(parents=True, exist_ok=True)
        monthly_data.to_parquet(file_path, index=False)


def build_features(
    symbol: str,
    timeframe: str,
    settings: Settings | None = None,
    overwrite: bool = False,
) -> pd.DataFrame:
    settings = settings or get_settings()
    cleaned = load_cleaned(symbol, timeframe)
    features = compute_features(cleaned, timeframe, settings)
    save_derived(features, settings, overwrite=overwrite)
    logger.info(
        "Built %s %s features: %s rows, %s columns",
        symbol,
        timeframe,
        len(features),
        len(features.columns),
    )
    return features
