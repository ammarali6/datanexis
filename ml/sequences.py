from dataclasses import dataclass

import numpy as np
import pandas as pd
from sklearn.preprocessing import StandardScaler

from app.core.config import Settings, get_settings
from app.schemas.ohlcv import timeframe_to_timedelta
from ml.features import build_ml_features


SEQUENCE_FEATURE_COLUMNS = (
    "log_return_1",
    "range_over_close",
    "body_ratio",
    "rsi_14",
    "ema20_dist_atr",
    "ema50_dist_atr",
    "atr_pct",
    "bollinger_percent_b",
    "log_volume_change",
)


@dataclass(frozen=True)
class SequenceBatch:
    values: np.ndarray
    labels: np.ndarray
    timestamps: pd.Series


def build_sequence_features(
    features: pd.DataFrame,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    if features.empty:
        raise ValueError("Sequence features cannot be built from empty data.")
    base_features = build_ml_features(features, settings)
    volume = pd.to_numeric(features["volume"], errors="coerce")
    log_volume = np.log(volume.where(volume.gt(0)))
    return pd.DataFrame(
        {
            "log_return_1": base_features["log_return_1"],
            "range_over_close": pd.to_numeric(
                features["range"], errors="coerce"
            )
            .div(pd.to_numeric(features["close"], errors="coerce"))
            .replace([np.inf, -np.inf], np.nan),
            "body_ratio": pd.to_numeric(features["body_ratio"], errors="coerce"),
            "rsi_14": base_features["rsi_14"],
            "ema20_dist_atr": base_features["ema20_dist_atr"],
            "ema50_dist_atr": base_features["ema50_dist_atr"],
            "atr_pct": base_features["atr_pct"],
            "bollinger_percent_b": base_features["bollinger_percent_b"],
            "log_volume_change": log_volume.diff(),
        },
        index=features.index,
    ).loc[:, list(SEQUENCE_FEATURE_COLUMNS)]


def build_latest_sequence(
    features: pd.DataFrame,
    window_size: int = 48,
    settings: Settings | None = None,
) -> np.ndarray:
    settings = settings or get_settings()
    if window_size != 48:
        raise ValueError("GRU inference requires the trained 48-candle window.")
    if features.empty:
        raise ValueError("GRU inference features cannot be empty.")
    required_columns = {
        "timestamp",
        "timeframe",
        "volume",
        "range",
        "close",
        "body_ratio",
        "is_warmup",
        "gap_in_lookback",
    }
    missing_columns = sorted(required_columns.difference(features.columns))
    if missing_columns:
        raise ValueError(
            f"GRU inference features are missing columns: {missing_columns}"
        )
    if set(features["timeframe"].astype(str)) != {settings.primary_timeframe}:
        raise ValueError(
            f"GRU inference requires {settings.primary_timeframe} candles."
        )
    data = (
        features.sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    if len(data) < window_size:
        raise ValueError(
            f"GRU inference requires at least {window_size} closed candles."
        )
    window = data.tail(window_size).reset_index(drop=True)
    timestamps = pd.to_datetime(window["timestamp"], utc=True)
    duration = pd.Timedelta(timeframe_to_timedelta(settings.primary_timeframe))
    if timestamps.diff().iloc[1:].ne(duration).any():
        raise ValueError("GRU inference window contains a candle gap.")
    if window["is_warmup"].fillna(True).astype(bool).any():
        raise ValueError("GRU inference window contains warmup candles.")
    if window["gap_in_lookback"].fillna(True).astype(bool).any():
        raise ValueError("GRU inference window contains invalid lookback gaps.")
    values = build_sequence_features(data, settings).tail(window_size).to_numpy(
        dtype="float64"
    )
    if not np.isfinite(values).all():
        raise ValueError("GRU inference window contains incomplete features.")
    return values[np.newaxis, :, :]


def build_sequence_batch(
    features: pd.DataFrame,
    labelled_rows: pd.DataFrame,
    window_size: int = 48,
    settings: Settings | None = None,
) -> SequenceBatch:
    settings = settings or get_settings()
    if window_size not in (24, 48, 96):
        raise ValueError("Sequence window size must be one of 24, 48, or 96.")
    if features.empty or labelled_rows.empty:
        raise ValueError("Sequence inputs cannot be empty.")
    if set(features["timeframe"].astype(str)) != {settings.primary_timeframe}:
        raise ValueError(
            f"Sequence inputs must use only {settings.primary_timeframe} candles."
        )

    data = (
        features.sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    sequence_features = build_sequence_features(data, settings)
    values = sequence_features.to_numpy(dtype="float64")
    eligible = (
        ~data["is_warmup"].fillna(True).astype(bool).to_numpy()
        & np.isfinite(values).all(axis=1)
    )

    duration = pd.Timedelta(timeframe_to_timedelta(settings.primary_timeframe))
    gaps = timestamps.diff().ne(duration).to_numpy(copy=True)
    if len(gaps):
        gaps[0] = False
    timestamp_positions = {
        timestamp.value: position
        for position, timestamp in enumerate(timestamps)
    }

    windows: list[np.ndarray] = []
    labels: list[int] = []
    target_timestamps: list[pd.Timestamp] = []
    for row in labelled_rows.itertuples(index=False):
        target_time = pd.Timestamp(row.timestamp)
        if target_time.tzinfo is None:
            target_time = target_time.tz_localize("UTC")
        else:
            target_time = target_time.tz_convert("UTC")
        target_position = timestamp_positions.get(target_time.value)
        if target_position is None:
            continue
        window_start = target_position - window_size + 1
        if window_start < 0:
            continue
        window_indices = slice(window_start, target_position + 1)
        if (
            not eligible[window_indices].all()
            or gaps[window_start + 1 : target_position + 1].any()
        ):
            continue
        windows.append(values[window_indices])
        labels.append(int(row.y))
        target_timestamps.append(target_time)

    if not windows:
        raise ValueError(
            f"No valid {window_size}-candle sequences remain after gap and warm-up checks."
        )
    return SequenceBatch(
        values=np.stack(windows),
        labels=np.asarray(labels, dtype="int64"),
        timestamps=pd.Series(target_timestamps, dtype="datetime64[ns, UTC]"),
    )


def scale_sequence_batches(
    train: SequenceBatch,
    validation: SequenceBatch,
) -> tuple[StandardScaler, SequenceBatch, SequenceBatch]:
    scaler = StandardScaler()
    train_shape = train.values.shape
    validation_shape = validation.values.shape
    feature_count = train_shape[-1]
    scaler.fit(train.values.reshape(-1, feature_count))
    scaled_train = scaler.transform(
        train.values.reshape(-1, feature_count)
    ).reshape(train_shape)
    scaled_validation = scaler.transform(
        validation.values.reshape(-1, feature_count)
    ).reshape(validation_shape)
    return (
        scaler,
        SequenceBatch(scaled_train, train.labels, train.timestamps),
        SequenceBatch(scaled_validation, validation.labels, validation.timestamps),
    )
