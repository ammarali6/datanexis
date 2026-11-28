import json
import sys
from pathlib import Path
from typing import Any

import pandas as pd


BACKEND_PATH = Path(__file__).resolve().parents[1] / "backend"
PROJECT_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PROJECT_ROOT))
sys.path.insert(0, str(BACKEND_PATH))

from app.core.config import Settings, get_settings
from app.core.logging import get_logger
from app.schemas.ohlcv import timeframe_to_timedelta
from app.services.analogs.vectors import load_feature_data, with_vector_features
from ml.splits import get_split


logger = get_logger(__name__)


def build_ml_dataset(
    symbol: str,
    timeframe: str | None = None,
    settings: Settings | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    timeframe = timeframe or settings.primary_timeframe
    if timeframe != settings.primary_timeframe:
        raise ValueError(
            f"ML datasets are restricted to primary timeframe "
            f"{settings.primary_timeframe}, got {timeframe}."
        )

    data = load_feature_data(symbol, timeframe, settings)
    data = with_vector_features(data, settings).sort_values(
        "timestamp"
    ).reset_index(drop=True)
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    duration = pd.Timedelta(timeframe_to_timedelta(timeframe))
    horizon = settings.label_horizon_candles

    gap_before = timestamps.diff().ne(duration)
    if not gap_before.empty:
        gap_before.iloc[0] = False

    end_date = pd.Timestamp(settings.test_end, tz="UTC")
    in_protocol_range = (
        timestamps.dt.normalize().ge(pd.Timestamp(settings.backfill_start, tz="UTC"))
        & timestamps.dt.normalize().le(end_date)
    )
    feature_columns = [
        column
        for column in data.columns
        if column not in ("timestamp", "symbol", "timeframe", "source")
    ]
    complete_features = data[feature_columns].notna().all(axis=1)
    base_eligible = (
        in_protocol_range
        & ~data["is_warmup"].fillna(True).astype(bool)
        & ~data["gap_in_lookback"].fillna(True).astype(bool)
        & complete_features
    )

    closes = pd.to_numeric(data["close"], errors="coerce").to_numpy()
    rows: list[int] = []
    labels: list[int] = []
    for row_index in range(len(data)):
        future_index = row_index + horizon
        if future_index >= len(data) or not base_eligible.iloc[row_index]:
            continue
        if not in_protocol_range.iloc[future_index]:
            continue
        if gap_before.iloc[row_index + 1 : future_index + 1].any():
            continue
        rows.append(row_index)
        labels.append(int(closes[future_index] > closes[row_index]))

    dataset = data.iloc[rows].copy().reset_index(drop=True)
    dataset["y"] = labels
    return dataset


def _dataset_manifest(dataset: pd.DataFrame) -> dict[str, Any]:
    if dataset.empty:
        date_range = None
    else:
        date_range = {
            "start": pd.Timestamp(dataset["timestamp"].min()).isoformat(),
            "end": pd.Timestamp(dataset["timestamp"].max()).isoformat(),
        }
    positive = int(dataset["y"].sum()) if not dataset.empty else 0
    return {
        "rows": len(dataset),
        "class_balance": {
            "up": positive,
            "down": len(dataset) - positive,
            "share_up": positive / len(dataset) if len(dataset) else None,
        },
        "date_range": date_range,
    }


def build_all_datasets(
    settings: Settings | None = None,
) -> dict[str, pd.DataFrame]:
    settings = settings or get_settings()
    datasets = {
        symbol: build_ml_dataset(symbol, settings=settings)
        for symbol in settings.symbols
    }
    targets = {
        symbol: settings.paths.derived
        / f"ml_dataset_{symbol.replace('/', '')}_{settings.primary_timeframe}.parquet"
        for symbol in settings.symbols
    }
    manifest_path = settings.paths.derived / "ml_dataset_manifest.json"
    existing = [path for path in [*targets.values(), manifest_path] if path.exists()]
    if existing:
        raise FileExistsError(
            "Refusing to overwrite existing ML dataset output(s): "
            + ", ".join(str(path) for path in existing)
        )

    manifest = {
        f"{symbol}_{settings.primary_timeframe}": _dataset_manifest(dataset)
        for symbol, dataset in datasets.items()
    }
    for symbol, dataset in datasets.items():
        dataset.to_parquet(targets[symbol], index=False)
        logger.info(
            "Saved ML dataset %s: %s rows",
            targets[symbol],
            len(dataset),
        )
    manifest_path.write_text(
        json.dumps(manifest, indent=2) + "\n",
        encoding="utf-8",
    )

    for symbol, dataset in datasets.items():
        for split_name in ("train", "validation", "test"):
            split = get_split(dataset, split_name, settings)
            up_share = float(split["y"].mean()) if not split.empty else None
            print(
                f"{symbol} {split_name}: rows={len(split)}, "
                f"share_y1={up_share}"
            )
    return datasets


if __name__ == "__main__":
    build_all_datasets()
