"""Export a closed-bar, train/validation-only feature file for approved jobs."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import pandas as pd

from app.core.config import Settings, get_settings
from app.services.bias import DAILY_FEATURE_DEFINITION, DAILY_LABEL_DEFINITION, build_daily_bias_rows
from app.services.history import dataset_version, load_analysis_candles


FEATURE_COLUMNS = [
    "prior_return_1d",
    "prior_return_3d",
    "prior_return_7d",
    "prior_volatility_14d_pct",
    "prior_day_range_pct",
    "prior_day_direction",
    "weekday_number",
    "month_number",
]
EXPORT_COLUMNS = [
    "symbol",
    "dataset_version",
    "day",
    "split",
    *FEATURE_COLUMNS,
    "target_bullish",
]


def export_daily_bias_dataset(
    output_path: Path,
    settings: Settings | None = None,
) -> tuple[Path, Path]:
    """Write only engineered training and validation rows plus a sidecar manifest.

    The shared history loader caps monthly partitions and Parquet filters at the
    configured validation end. The locked test split is never loaded or copied.
    """
    settings = settings or get_settings()
    output_path = Path(output_path).expanduser().resolve()
    manifest_path = output_path.with_suffix(".metadata.json")
    if output_path.suffix.casefold() != ".csv":
        raise ValueError("The output path must end in .csv.")
    if output_path.exists() or manifest_path.exists():
        raise FileExistsError(
            "Refusing to overwrite an existing export or metadata file; choose a new path."
        )

    train_end = pd.Timestamp(settings.train_end, tz="UTC")
    validation_cutoff = pd.Timestamp(settings.val_end, tz="UTC") + pd.Timedelta(days=1)
    data_version = dataset_version(settings)
    frames: list[pd.DataFrame] = []
    row_counts: dict[str, dict[str, int]] = {}
    effective_as_of: dict[str, str] = {}

    for symbol in settings.symbols:
        candles, response_as_of, cutoff = load_analysis_candles(
            symbol,
            "1h",
            validation_cutoff,
            settings,
        )
        rows = build_daily_bias_rows(candles, cutoff)
        if rows.empty:
            raise ValueError(f"No complete daily-bias rows are available for {symbol}.")
        rows = rows.copy()
        rows["split"] = ""
        rows.loc[rows["day"].le(train_end), "split"] = "train"
        rows.loc[
            rows["day"].gt(train_end) & rows["day"].lt(validation_cutoff), "split"
        ] = "validation"
        rows = rows.loc[rows["split"].ne("")].copy()
        if rows.empty or (rows["day"] >= validation_cutoff).any():
            raise ValueError(f"Export range exceeded train/validation dates for {symbol}.")

        rows.insert(0, "symbol", symbol)
        rows.insert(1, "dataset_version", data_version)
        rows["day"] = rows["day"].dt.strftime("%Y-%m-%d")
        selected = rows.loc[:, EXPORT_COLUMNS].reset_index(drop=True)
        frames.append(selected)
        row_counts[symbol] = {
            split: int(selected["split"].eq(split).sum())
            for split in ("train", "validation")
        }
        effective_as_of[symbol] = response_as_of.isoformat()

    export = pd.concat(frames, ignore_index=True)
    if export.empty:
        raise ValueError("No train/validation feature rows were produced.")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    export.to_csv(output_path, index=False, float_format="%.12g")
    digest = hashlib.sha256(output_path.read_bytes()).hexdigest()
    try:
        project_commit = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=settings.project_root,
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        project_commit = None

    metadata = {
        "schema_version": "daily-bias-training-export-v1",
        "dataset_version": data_version,
        "project_commit": project_commit,
        "symbols": list(settings.symbols),
        "train_end_inclusive": settings.train_end,
        "validation_start_inclusive": (
            (pd.Timestamp(settings.train_end, tz="UTC") + pd.Timedelta(days=1))
            .date()
            .isoformat()
        ),
        "validation_end_inclusive": settings.val_end,
        "locked_test_start": settings.test_start,
        "effective_as_of_by_symbol": effective_as_of,
        "rows_by_symbol_and_split": row_counts,
        "features": FEATURE_COLUMNS,
        "target_column": "target_bullish",
        "target_definition": DAILY_LABEL_DEFINITION,
        "feature_definition": DAILY_FEATURE_DEFINITION,
        "csv_sha256": digest,
    }
    manifest_path.write_text(
        json.dumps(metadata, indent=2, sort_keys=True) + "\n",
        encoding="utf-8",
    )
    return output_path, manifest_path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Export engineered daily-bias features through validation only."
    )
    parser.add_argument(
        "--output",
        required=True,
        type=Path,
        help="New CSV path outside Git; the JSON metadata sidecar is written beside it.",
    )
    arguments = parser.parse_args()
    csv_path, metadata_path = export_daily_bias_dataset(arguments.output)
    print(f"CSV: {csv_path}")
    print(f"Metadata: {metadata_path}")
    print("The CSV contains engineered features and labels, not raw candles.")
    print("Only train and validation dates are exported; the locked test is excluded.")


if __name__ == "__main__":
    main()
