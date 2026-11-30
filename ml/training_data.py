from pathlib import Path

import numpy as np
import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.ohlcv import timeframe_to_timedelta
from ml.features import ML_FEATURE_COLUMNS, build_ml_features
from ml.splits import get_split


def _inclusive_date_end(value: str) -> pd.Timestamp:
    return (
        pd.Timestamp(value, tz="UTC")
        + pd.Timedelta(days=1)
        - pd.Timedelta(nanoseconds=1)
    )


def training_feature_paths(
    symbol: str,
    settings: Settings | None = None,
) -> list[Path]:
    settings = settings or get_settings()
    validation_end = pd.Timestamp(settings.val_end, tz="UTC")
    if not validation_end.is_month_end:
        raise ValueError(
            "The validation boundary must be month-end so training can exclude "
            "locked-test monthly feature files without reading them."
        )

    partition = (
        settings.paths.derived
        / symbol.replace("/", "")
        / settings.primary_timeframe
    )
    paths = [
        path
        for path in sorted(partition.glob("*.parquet"))
        if path.stem <= validation_end.strftime("%Y-%m")
    ]
    if not paths:
        raise FileNotFoundError(
            f"No pre-test feature partitions found for {symbol} "
            f"through {settings.val_end}: {partition}"
        )
    return paths


def load_training_features(
    symbol: str,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    paths = training_feature_paths(symbol, settings)
    data = (
        pd.concat(
            [pd.read_parquet(path) for path in paths],
            ignore_index=True,
        )
        .sort_values("timestamp")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    return data.loc[
        timestamps.le(_inclusive_date_end(settings.val_end))
    ].reset_index(drop=True)


def build_train_validation_datasets(
    features: pd.DataFrame,
    settings: Settings | None = None,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    settings = settings or get_settings()
    if features.empty:
        raise ValueError("No feature rows are available for model preparation.")
    if set(features["timeframe"].astype(str)) != {settings.primary_timeframe}:
        raise ValueError(
            f"Training data must use only {settings.primary_timeframe} candles."
        )
    validation_end = _inclusive_date_end(settings.val_end)
    input_timestamps = pd.to_datetime(features["timestamp"], utc=True)
    if input_timestamps.gt(validation_end).any():
        raise ValueError(
            "Training features contain rows after validation end; refusing to "
            "process locked-test-period rows."
        )

    data = (
        features.sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    data = data.loc[timestamps.le(validation_end)].reset_index(drop=True)
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    ml_features = build_ml_features(data, settings)
    duration = pd.Timedelta(timeframe_to_timedelta(settings.primary_timeframe))
    horizon = settings.label_horizon_candles
    protocol_start = pd.Timestamp(settings.backfill_start, tz="UTC")
    train_end = _inclusive_date_end(settings.train_end)
    gap_before = timestamps.diff().ne(duration)
    if not gap_before.empty:
        gap_before.iloc[0] = False

    numeric_features = ml_features.loc[:, list(ML_FEATURE_COLUMNS)].apply(
        pd.to_numeric,
        errors="coerce",
    )
    complete_features = numeric_features.notna().all(axis=1) & pd.Series(
        np.isfinite(numeric_features.to_numpy(dtype="float64")).all(axis=1),
        index=numeric_features.index,
    )
    eligible = (
        timestamps.ge(protocol_start)
        & ~data["is_warmup"].fillna(True).astype(bool)
        & ~data["gap_in_lookback"].fillna(True).astype(bool)
        & complete_features
    )
    closes = pd.to_numeric(data["close"], errors="coerce").to_numpy()
    rows: list[int] = []
    labels: list[int] = []
    for row_index, timestamp in enumerate(timestamps):
        if not eligible.iloc[row_index]:
            continue
        if timestamp <= train_end:
            split_end = train_end
        elif timestamp <= validation_end:
            split_end = validation_end
        else:
            continue
        future_index = row_index + horizon
        if future_index >= len(data) or timestamps.iloc[future_index] > split_end:
            continue
        if gap_before.iloc[row_index + 1 : future_index + 1].any():
            continue
        rows.append(row_index)
        labels.append(int(closes[future_index] > closes[row_index]))

    metadata_columns = [
        column
        for column in ("timestamp", "symbol", "timeframe", "source")
        if column in data.columns
    ]
    dataset = data.iloc[rows][metadata_columns].reset_index(drop=True)
    dataset = pd.concat(
        [
            dataset,
            ml_features.iloc[rows].reset_index(drop=True),
        ],
        axis=1,
    )
    dataset["y"] = labels
    train = get_split(dataset, "train", settings)
    validation = get_split(dataset, "validation", settings)
    if train.empty or validation.empty:
        raise ValueError(
            "Both train and validation splits need eligible rows; "
            f"got {len(train)} train and {len(validation)} validation rows."
        )
    return train.reset_index(drop=True), validation.reset_index(drop=True)
