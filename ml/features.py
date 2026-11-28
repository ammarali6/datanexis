import numpy as np
import pandas as pd

from app.core.config import Settings, get_settings
from app.services.features.zones import capped_zone_distances


ML_FEATURE_COLUMNS = (
    "rsi_14",
    "bollinger_percent_b",
    "bollinger_bandwidth",
    "ema20_dist_atr",
    "ema50_dist_atr",
    "ema_spread_atr",
    "atr_pct",
    "range_atr",
    "body_ratio",
    "upper_wick_ratio",
    "lower_wick_ratio",
    "direction",
    "log_return_1",
    "log_return_4",
    "log_return_24",
    "volume_ratio_24",
    "trend_state_code",
    "high_structure_code",
    "low_structure_code",
    "bullish_bos",
    "bearish_bos",
    "close_to_previous_week_high_atr",
    "close_to_previous_week_low_atr",
    "close_to_previous_week_close_atr",
    "nearest_support_distance_atr",
    "nearest_resistance_distance_atr",
    "has_support_zone",
    "has_resistance_zone",
    "support_zone_count",
    "resistance_zone_count",
    "in_contested_zone",
    "has_open_bullish_fvg",
    "has_open_bearish_fvg",
    "equal_highs",
    "equal_lows",
)


def _safe_ratio(numerator: pd.Series, denominator: pd.Series) -> pd.Series:
    denominator = pd.to_numeric(denominator, errors="coerce")
    numerator = pd.to_numeric(numerator, errors="coerce")
    return numerator.div(denominator.where(denominator.ne(0))).replace(
        [np.inf, -np.inf],
        np.nan,
    )


def build_ml_features(
    df: pd.DataFrame,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    periods = settings.indicator_periods
    close = pd.to_numeric(df["close"], errors="coerce")
    atr = pd.to_numeric(df[f"atr_{periods.atr}"], errors="coerce")
    candle_range = pd.to_numeric(df["range"], errors="coerce")
    volume = pd.to_numeric(df["volume"], errors="coerce")

    log_return_names = ("log_return_1", "log_return_4", "log_return_24")
    if len(settings.ml_log_return_periods) != len(log_return_names):
        raise ValueError(
            "ml_log_return_periods must have one period for each configured "
            "log-return feature."
        )

    support_distance = capped_zone_distances(df, settings)
    feature_values: dict[str, pd.Series] = {
        "rsi_14": pd.to_numeric(df[f"rsi_{periods.rsi}"], errors="coerce"),
        "bollinger_percent_b": pd.to_numeric(
            df["bollinger_percent_b"], errors="coerce"
        ),
        "bollinger_bandwidth": pd.to_numeric(
            df["bollinger_bandwidth"], errors="coerce"
        ),
        "ema20_dist_atr": _safe_ratio(
            close - df[f"ema_{periods.ema_fast}"],
            atr,
        ),
        "ema50_dist_atr": _safe_ratio(
            close - df[f"ema_{periods.ema_slow}"],
            atr,
        ),
        "ema_spread_atr": _safe_ratio(
            df[f"ema_{periods.ema_fast}"] - df[f"ema_{periods.ema_slow}"],
            atr,
        ),
        "atr_pct": _safe_ratio(atr, close),
        "range_atr": _safe_ratio(candle_range, atr),
        "body_ratio": pd.to_numeric(df["body_ratio"], errors="coerce"),
        "upper_wick_ratio": _safe_ratio(df["upper_wick"], candle_range).where(
            candle_range.ne(0),
            0.0,
        ),
        "lower_wick_ratio": _safe_ratio(df["lower_wick"], candle_range).where(
            candle_range.ne(0),
            0.0,
        ),
        "direction": pd.to_numeric(df["direction"], errors="coerce"),
        "volume_ratio_24": _safe_ratio(
            volume,
            volume.rolling(
                window=settings.ml_volume_ratio_period,
                min_periods=1,
            ).mean(),
        ).fillna(0.0),
        "trend_state_code": df["trend_state"]
        .map({"uptrend": 1.0, "range": 0.0, "downtrend": -1.0})
        .fillna(0.0),
        "high_structure_code": df["last_high_structure"]
        .map({"HH": 1.0, "LH": -1.0})
        .fillna(0.0),
        "low_structure_code": df["last_low_structure"]
        .map({"HL": 1.0, "LL": -1.0})
        .fillna(0.0),
        "bullish_bos": df["bullish_bos"].fillna(False).astype("int8"),
        "bearish_bos": df["bearish_bos"].fillna(False).astype("int8"),
        "close_to_previous_week_high_atr": pd.to_numeric(
            df["close_to_previous_week_high_atr"], errors="coerce"
        ),
        "close_to_previous_week_low_atr": pd.to_numeric(
            df["close_to_previous_week_low_atr"], errors="coerce"
        ),
        "close_to_previous_week_close_atr": pd.to_numeric(
            df["close_to_previous_week_close_atr"], errors="coerce"
        ),
        "nearest_support_distance_atr": support_distance[
            "nearest_support_distance_atr"
        ],
        "nearest_resistance_distance_atr": support_distance[
            "nearest_resistance_distance_atr"
        ],
        "has_support_zone": df["nearest_support_upper"].notna().astype("int8"),
        "has_resistance_zone": df["nearest_resistance_lower"]
        .notna()
        .astype("int8"),
        "support_zone_count": pd.to_numeric(
            df["support_zone_count"], errors="coerce"
        ).fillna(0),
        "resistance_zone_count": pd.to_numeric(
            df["resistance_zone_count"], errors="coerce"
        ).fillna(0),
        "in_contested_zone": pd.to_numeric(
            df["contested_zone_count"], errors="coerce"
        ).fillna(0).gt(0).astype("int8"),
        "has_open_bullish_fvg": df["bullish_fvg_status"]
        .isin(("open", "partially filled"))
        .astype("int8"),
        "has_open_bearish_fvg": df["bearish_fvg_status"]
        .isin(("open", "partially filled"))
        .astype("int8"),
        "equal_highs": df["equal_highs"].fillna(False).astype("int8"),
        "equal_lows": df["equal_lows"].fillna(False).astype("int8"),
    }

    for column, period in zip(log_return_names, settings.ml_log_return_periods):
        feature_values[column] = np.log(close / close.shift(period)).replace(
            [np.inf, -np.inf],
            np.nan,
        )

    features = pd.DataFrame(feature_values, index=df.index).reindex(
        columns=ML_FEATURE_COLUMNS
    ).replace([np.inf, -np.inf], np.nan)
    warmup = df["is_warmup"].fillna(False).astype(bool)
    features.loc[warmup] = features.loc[warmup].fillna(0.0)
    return features
