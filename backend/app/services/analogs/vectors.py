import json
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
from sklearn.preprocessing import StandardScaler

from app.core.config import Settings, get_settings


def feature_columns(settings: Settings | None = None) -> list[str]:
    settings = settings or get_settings()
    periods = settings.indicator_periods
    return [
        f"rsi_{periods.rsi}",
        f"close_minus_ema_{periods.ema_fast}_atr",
        f"close_minus_ema_{periods.ema_slow}_atr",
        f"atr_{periods.atr}_over_close",
        "bollinger_percent_b",
        "bollinger_bandwidth",
        "trend_state_encoded",
        "nearest_support_distance_atr",
        "nearest_resistance_distance_atr",
    ]


def with_vector_features(
    df: pd.DataFrame,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    result = df.copy()
    periods = settings.indicator_periods
    atr_column = f"atr_{periods.atr}"

    if "nearest_support_distance_atr" not in result.columns:
        result["nearest_support_distance_atr"] = (
            result["close"] - result["nearest_support_upper"]
        ) / result[atr_column]
    if "nearest_resistance_distance_atr" not in result.columns:
        result["nearest_resistance_distance_atr"] = (
            result["nearest_resistance_lower"] - result["close"]
        ) / result[atr_column]

    result[f"close_minus_ema_{periods.ema_fast}_atr"] = (
        result["close"] - result[f"ema_{periods.ema_fast}"]
    ) / result[atr_column]
    result[f"close_minus_ema_{periods.ema_slow}_atr"] = (
        result["close"] - result[f"ema_{periods.ema_slow}"]
    ) / result[atr_column]
    result[f"atr_{periods.atr}_over_close"] = result[atr_column] / result["close"]
    result["trend_state_encoded"] = result["trend_state"].map(
        {"uptrend": 1.0, "range": 0.0, "downtrend": -1.0}
    )
    return result


def eligible_vectors(
    df: pd.DataFrame,
    settings: Settings | None = None,
) -> tuple[pd.DataFrame, pd.DataFrame, list[str]]:
    settings = settings or get_settings()
    features = with_vector_features(df, settings)
    columns = feature_columns(settings)
    values = features[columns].apply(pd.to_numeric, errors="coerce")
    finite_rows = np.isfinite(values.to_numpy(dtype="float64")).all(axis=1)
    valid = (
        ~features["is_warmup"].fillna(True).astype(bool)
        & ~features["gap_in_lookback"].fillna(True).astype(bool)
        & features[columns].notna().all(axis=1)
        & finite_rows
    )
    eligible = features.loc[valid].copy().reset_index(drop=True)
    eligible_values = values.loc[valid].reset_index(drop=True)
    eligible["_row_index"] = np.flatnonzero(valid.to_numpy())
    return eligible, eligible_values, columns


def fit_scaler(
    df: pd.DataFrame,
    settings: Settings | None = None,
    as_of: Any | None = None,
) -> dict[str, Any]:
    settings = settings or get_settings()
    eligible, values, columns = eligible_vectors(df, settings)
    training_end = pd.Timestamp(settings.train_end, tz="UTC")
    timestamps = pd.to_datetime(eligible["timestamp"], utc=True)
    training_mask = timestamps.dt.normalize().le(training_end)
    if as_of is not None:
        cutoff = pd.Timestamp(as_of)
        if cutoff.tzinfo is None:
            cutoff = cutoff.tz_localize("UTC")
        else:
            cutoff = cutoff.tz_convert("UTC")
        training_mask &= timestamps.le(cutoff)

    training_values = values.loc[training_mask]
    if training_values.empty:
        raise ValueError("No eligible training-period rows are available to fit scaler.")

    scaler = StandardScaler()
    scaler.fit(training_values)
    return {
        "feature_columns": columns,
        "mean": scaler.mean_.tolist(),
        "scale": scaler.scale_.tolist(),
        "fit_rows": int(scaler.n_samples_seen_),
        "train_end": settings.train_end,
    }


def _scaler_path(
    settings: Settings,
    scaler_path: str | Path | None,
) -> Path:
    if scaler_path is not None:
        return Path(scaler_path)
    return settings.project_root / "ml" / "results" / "analog_scaler.json"


def load_or_fit_scaler(
    df: pd.DataFrame,
    settings: Settings | None = None,
    scaler_path: str | Path | None = None,
    as_of: Any | None = None,
) -> dict[str, Any]:
    settings = settings or get_settings()
    target_path = _scaler_path(settings, scaler_path)
    if as_of is not None:
        cutoff = pd.Timestamp(as_of)
        if cutoff.tzinfo is None:
            cutoff = cutoff.tz_localize("UTC")
        else:
            cutoff = cutoff.tz_convert("UTC")
        training_end = pd.Timestamp(settings.train_end, tz="UTC")
        if cutoff.normalize() <= training_end:
            return fit_scaler(df, settings, as_of=cutoff)

    if target_path.exists():
        with target_path.open(encoding="utf-8") as scaler_file:
            scaler = json.load(scaler_file)
        if scaler["feature_columns"] != feature_columns(settings):
            raise ValueError(
                f"Scaler feature columns do not match current settings: {target_path}"
            )
        return scaler

    scaler = fit_scaler(df, settings)
    target_path.parent.mkdir(parents=True, exist_ok=True)
    try:
        with target_path.open("x", encoding="utf-8") as scaler_file:
            json.dump(scaler, scaler_file, indent=2)
            scaler_file.write("\n")
    except FileExistsError:
        with target_path.open(encoding="utf-8") as scaler_file:
            scaler = json.load(scaler_file)
    return scaler


def build_feature_vectors(
    df: pd.DataFrame,
    settings: Settings | None = None,
    scaler_path: str | Path | None = None,
    as_of: Any | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    eligible, values, columns = eligible_vectors(df, settings)
    scaler = load_or_fit_scaler(
        df,
        settings,
        scaler_path=scaler_path,
        as_of=as_of,
    )
    if scaler["feature_columns"] != columns:
        raise ValueError("Scaler feature columns do not match current feature vector.")

    standardized = (
        values.to_numpy(dtype="float64") - np.asarray(scaler["mean"])
    ) / np.asarray(scaler["scale"])
    vectors = pd.DataFrame(standardized, columns=columns)
    vectors.insert(0, "_row_index", eligible["_row_index"].to_numpy())
    vectors.insert(0, "timestamp", eligible["timestamp"].to_numpy())
    return vectors


def load_feature_data(
    symbol: str,
    timeframe: str,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    partition = (
        settings.paths.derived / symbol.replace("/", "") / timeframe
    )
    paths = sorted(partition.glob("*.parquet"))
    if not paths:
        raise FileNotFoundError(
            f"No derived feature files found for {symbol} {timeframe}: {partition}"
        )
    return (
        pd.concat([pd.read_parquet(path) for path in paths], ignore_index=True)
        .sort_values("timestamp")
        .reset_index(drop=True)
    )
