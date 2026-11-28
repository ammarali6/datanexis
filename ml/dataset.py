import argparse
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
from app.services.analogs.vectors import load_feature_data
from ml.features import ML_FEATURE_COLUMNS, build_ml_features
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

    data = load_feature_data(symbol, timeframe, settings).sort_values(
        "timestamp"
    ).reset_index(drop=True)
    ml_features = build_ml_features(data, settings)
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
    complete_features = ml_features[list(ML_FEATURE_COLUMNS)].notna().all(axis=1)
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

    metadata_columns = [
        column
        for column in ("timestamp", "symbol", "timeframe", "source")
        if column in data.columns
    ]
    dataset = data.iloc[rows][metadata_columns].copy().reset_index(drop=True)
    dataset = pd.concat(
        [
            dataset,
            ml_features.iloc[rows].reset_index(drop=True),
        ],
        axis=1,
    )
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
        "feature_columns": list(ML_FEATURE_COLUMNS),
        "class_balance": {
            "up": positive,
            "down": len(dataset) - positive,
            "share_up": positive / len(dataset) if len(dataset) else None,
        },
        "date_range": date_range,
    }


def _year_counts(data: pd.DataFrame) -> dict[str, int]:
    if data.empty:
        return {}
    years = pd.to_datetime(data["timestamp"], utc=True).dt.year
    counts = years.value_counts().sort_index()
    return {str(int(year)): int(count) for year, count in counts.items()}


def _drop_reason_report(
    data: pd.DataFrame,
    dataset: pd.DataFrame,
    settings: Settings,
) -> dict[str, Any]:
    ml_features = build_ml_features(data, settings)
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    duration = pd.Timedelta(timeframe_to_timedelta(settings.primary_timeframe))
    horizon = settings.label_horizon_candles
    end_date = pd.Timestamp(settings.test_end, tz="UTC")
    in_protocol_range = (
        timestamps.dt.normalize().ge(pd.Timestamp(settings.backfill_start, tz="UTC"))
        & timestamps.dt.normalize().le(end_date)
    )
    warmup = data["is_warmup"].fillna(True).astype(bool)
    lookback_gap = data["gap_in_lookback"].fillna(True).astype(bool)

    before_future_checks = in_protocol_range & ~warmup & ~lookback_gap
    gap_before = timestamps.diff().ne(duration)
    if not gap_before.empty:
        gap_before.iloc[0] = False

    future_window_missing = pd.Series(False, index=data.index)
    for row_index in before_future_checks[before_future_checks].index:
        future_index = row_index + horizon
        if future_index >= len(data) or not in_protocol_range.iloc[future_index]:
            future_window_missing.iloc[row_index] = True
            continue
        if gap_before.iloc[row_index + 1 : future_index + 1].any():
            future_window_missing.iloc[row_index] = True

    after_future_checks = before_future_checks & ~future_window_missing
    missing_by_column = ml_features.loc[
        after_future_checks, list(ML_FEATURE_COLUMNS)
    ].isna().sum()
    missing_features = ml_features[list(ML_FEATURE_COLUMNS)].isna().any(axis=1)
    missing_values_removed = after_future_checks & missing_features
    remaining = after_future_checks & ~missing_features
    remaining_data = data.loc[remaining]

    expected_timestamps = pd.to_datetime(
        remaining_data["timestamp"], utc=True
    ).reset_index(drop=True)
    actual_timestamps = pd.to_datetime(
        dataset["timestamp"], utc=True
    ).reset_index(drop=True)
    if not expected_timestamps.equals(actual_timestamps):
        raise ValueError(
            "Drop-reason report does not match the existing dataset rows."
        )

    split_rows: dict[str, dict[str, Any]] = {}
    for split_name in ("train", "validation", "test"):
        split = get_split(dataset, split_name, settings)
        split_rows[split_name] = {
            "rows": len(split),
            "share_y1": float(split["y"].mean()) if not split.empty else None,
        }

    year_values = timestamps.dt.year
    atr = pd.to_numeric(data[f"atr_{settings.indicator_periods.atr}"], errors="coerce")
    distance_missing: dict[str, dict[str, float]] = {}
    for year, year_indices in year_values.groupby(year_values).groups.items():
        year_data = data.loc[year_indices]
        support_missing = (
            year_data["nearest_support_upper"].isna()
            | atr.loc[year_indices].isna()
            | atr.loc[year_indices].eq(0)
        )
        resistance_missing = (
            year_data["nearest_resistance_lower"].isna()
            | atr.loc[year_indices].isna()
            | atr.loc[year_indices].eq(0)
        )
        distance_missing[str(int(year))] = {
            "nearest_support_distance_atr": float(support_missing.mean()),
            "nearest_resistance_distance_atr": float(resistance_missing.mean()),
        }

    if dataset.empty:
        date_range = None
    else:
        date_range = {
            "start": pd.Timestamp(dataset["timestamp"].min()).isoformat(),
            "end": pd.Timestamp(dataset["timestamp"].max()).isoformat(),
        }

    top_missing = [
        {"column": str(column), "missing_count": int(count)}
        for column, count in sorted(
            missing_by_column.items(),
            key=lambda item: (-int(item[1]), str(item[0])),
        )
        if count > 0
    ][:10]
    missing_value_counts = {
        str(column): int(count) for column, count in missing_by_column.items()
    }

    rows_removed = {
        "is_warmup": int((in_protocol_range & warmup).sum()),
        "gap_in_lookback": int(
            (in_protocol_range & ~warmup & lookback_gap).sum()
        ),
        "missing_future_window_or_gap": int(
            (before_future_checks & future_window_missing).sum()
        ),
        "missing_values": int(missing_values_removed.sum()),
    }

    return {
        "total_rows_before_filtering": len(data),
        "rows_outside_protocol_date_range": int((~in_protocol_range).sum()),
        "rows_removed_by_reason": rows_removed,
        "top_missing_feature_columns": top_missing,
        "missing_value_counts_by_feature": missing_value_counts,
        "rows_left": len(dataset),
        "rows_per_year_before_filtering": _year_counts(data),
        "rows_per_year_after_filtering": _year_counts(dataset),
        "date_range_remaining": date_range,
        "rows_per_split": split_rows,
        "zone_distance_missing_share_by_year": distance_missing,
    }


def _load_prepared_feature_data(
    symbol: str,
    settings: Settings,
) -> pd.DataFrame:
    return load_feature_data(
        symbol,
        settings.primary_timeframe,
        settings,
    ).sort_values("timestamp").reset_index(drop=True)


def _print_drop_reason_report(
    symbol: str,
    timeframe: str,
    report: dict[str, Any],
) -> None:
    print(f"\nDrop-reason report: {symbol} ({timeframe})")
    print(f"Total rows before filtering: {report['total_rows_before_filtering']}")
    print(
        "Rows outside configured protocol date range: "
        f"{report['rows_outside_protocol_date_range']}"
    )
    print("Rows removed by reason (sequential, in requested order):")
    for reason, count in report["rows_removed_by_reason"].items():
        print(f"  {reason}: {count}")
    print("Genuinely missing values by ML feature column:")
    for column, count in report["missing_value_counts_by_feature"].items():
        print(f"  {column}: {count}")
    print("Top feature columns by missing values before the missing-value filter:")
    if report["top_missing_feature_columns"]:
        for item in report["top_missing_feature_columns"]:
            print(f"  {item['column']}: {item['missing_count']}")
    else:
        print("  none")
    print(f"Rows left: {report['rows_left']}")

    print("Rows per year before filtering:")
    for year, count in report["rows_per_year_before_filtering"].items():
        print(f"  {year}: {count}")
    print("Rows per year after filtering:")
    for year, count in report["rows_per_year_after_filtering"].items():
        print(f"  {year}: {count}")

    date_range = report["date_range_remaining"]
    if date_range is None:
        print("Remaining date range: none")
    else:
        print(
            "Remaining date range: "
            f"{date_range['start']} to {date_range['end']}"
        )

    print("Rows per split and share of y=1:")
    for split_name, values in report["rows_per_split"].items():
        print(
            f"  {split_name}: rows={values['rows']}, "
            f"share_y1={values['share_y1']}"
        )

    print("By year, share of rows with missing zone distances (before filtering):")
    for year, values in report["zone_distance_missing_share_by_year"].items():
        print(
            f"  {year}: nearest_support_distance_atr="
            f"{values['nearest_support_distance_atr']:.6f}, "
            "nearest_resistance_distance_atr="
            f"{values['nearest_resistance_distance_atr']:.6f}"
        )


def build_all_datasets(
    settings: Settings | None = None,
    overwrite: bool = False,
) -> dict[str, pd.DataFrame]:
    settings = settings or get_settings()
    targets = {
        symbol: settings.paths.derived
        / f"ml_dataset_{symbol.replace('/', '')}_{settings.primary_timeframe}.parquet"
        for symbol in settings.symbols
    }
    manifest_path = settings.paths.derived / "ml_dataset_manifest.json"
    existing = [path for path in [*targets.values(), manifest_path] if path.exists()]
    if existing and not overwrite:
        raise FileExistsError(
            "Refusing to overwrite existing ML dataset output(s): "
            + ", ".join(str(path) for path in existing)
        )

    datasets = {
        symbol: build_ml_dataset(symbol, settings=settings)
        for symbol in settings.symbols
    }

    manifest: dict[str, Any] = {}
    reports: dict[str, dict[str, Any]] = {}
    for symbol, dataset in datasets.items():
        feature_data = _load_prepared_feature_data(symbol, settings)
        report = _drop_reason_report(feature_data, dataset, settings)
        reports[symbol] = report
        manifest[f"{symbol}_{settings.primary_timeframe}"] = {
            **_dataset_manifest(dataset),
            "drop_reason_report": report,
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

    for symbol, report in reports.items():
        _print_drop_reason_report(symbol, settings.primary_timeframe, report)
    return datasets


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build the configured ML datasets.")
    parser.add_argument(
        "--overwrite",
        action="store_true",
        help="Replace existing ML dataset Parquets and manifest.",
    )
    args = parser.parse_args()
    settings = get_settings()
    build_all_datasets(settings, overwrite=args.overwrite)
