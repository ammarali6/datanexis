"""Build a private, engineered-only package for the approved fractal pilot.

The export uses the shared feature loader, which caps monthly reads at
``val_end``. It never writes raw OHLCV values or opens the locked test split.
"""

from __future__ import annotations

import hashlib
import argparse
import json
import subprocess
import sys
import zipfile
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_ROOT = PROJECT_ROOT / "backend"
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.config import Settings, get_settings
from app.services.history import dataset_version, load_analysis_features
from app.schemas.ohlcv import timeframe_to_timedelta
from ml.sequences import SEQUENCE_FEATURE_COLUMNS, build_sequence_features


PILOT_SCHEMA_VERSION = "fractal-path-pilot-v1"
WINDOW_CANDLES = 48
HORIZON_CANDLES = 24
QUERY_HOUR_UTC = 11
MAX_COMPUTE_UNITS = 15.0
EVAL_BOOTSTRAP_BLOCK_DAYS = 7
EVAL_BOOTSTRAP_REPLICATES = 2000
DTW_SHORTLIST_SIZE = 200
DTW_RADIUS = 5


def _inclusive_end(day: str) -> pd.Timestamp:
    return pd.Timestamp(day, tz="UTC") + pd.Timedelta(days=1) - pd.Timedelta(
        nanoseconds=1
    )


def _z_normalize_rows(values: np.ndarray) -> np.ndarray:
    means = values.mean(axis=1, keepdims=True)
    deviations = values.std(axis=1, keepdims=True)
    safe_deviations = np.where(deviations > 1e-12, deviations, 1.0)
    normalized = (values - means) / safe_deviations
    normalized[deviations[:, 0] <= 1e-12] = 0.0
    return normalized.astype("float32")


def _frame_arrays(symbol: str, features: pd.DataFrame, settings: Settings) -> tuple[dict[str, np.ndarray], dict[str, Any]]:
    if features.empty:
        raise ValueError(f"No feature rows are available for {symbol}.")
    if symbol not in settings.symbols:
        raise ValueError(f"Unknown symbol: {symbol}")
    if set(features["timeframe"].astype(str)) != {settings.primary_timeframe}:
        raise ValueError("The fractal pilot accepts only the primary 1h timeframe.")

    data = (
        features.sort_values("timestamp", kind="stable")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    train_end = _inclusive_end(settings.train_end)
    validation_end = _inclusive_end(settings.val_end)
    if timestamps.gt(validation_end).any():
        raise ValueError("Feature rows exceed val_end; refusing post-validation data.")

    duration = pd.Timedelta(timeframe_to_timedelta(settings.primary_timeframe))
    horizon = int(settings.fractal_horizon_candles)
    window = int(settings.fractal_window_candles)
    if (window, horizon) != (WINDOW_CANDLES, HORIZON_CANDLES):
        raise ValueError("The approved pilot is fixed at a 48-candle window and 24-candle horizon.")
    if settings.primary_timeframe != "1h":
        raise ValueError("The approved pilot is fixed to 1h bars.")

    close = pd.to_numeric(data["close"], errors="coerce").to_numpy(dtype="float64")
    atr = pd.to_numeric(data["atr_14"], errors="coerce").to_numpy(dtype="float64")
    sequence = build_sequence_features(data, settings).to_numpy(dtype="float64")
    warmup = data["is_warmup"].fillna(True).astype(bool).to_numpy()
    gap_flag = data["gap_in_lookback"].fillna(True).astype(bool).to_numpy()
    timestamp_ns = timestamps.to_numpy(dtype="datetime64[ns]").astype("int64")
    gap_before = np.zeros(len(data), dtype=bool)
    if len(data) > 1:
        gap_before[1:] = np.diff(timestamp_ns) != duration.value
    gap_prefix = np.concatenate(([0], np.cumsum(gap_before, dtype=np.int64)))

    def interval_has_gap(start: int, end: int) -> bool:
        return bool(gap_prefix[end + 1] - gap_prefix[start + 1])

    # Model examples are sampled once per UTC day at 11:00. The horizon is
    # attached to the query close and must remain entirely inside its split.
    examples: dict[str, list[Any]] = {"train": [], "validation": []}
    for end_index, timestamp in enumerate(timestamps):
        if timestamp.hour != QUERY_HOUR_UTC or timestamp.minute or timestamp.second:
            continue
        start_index = end_index - window + 1
        path_end = end_index + horizon
        if start_index < 0 or path_end >= len(data):
            continue
        if timestamp <= train_end:
            split = "train"
            split_end = train_end
        elif timestamp <= validation_end:
            split = "validation"
            split_end = validation_end
        else:
            continue
        if timestamps.iloc[path_end] > split_end:
            continue
        if interval_has_gap(start_index, end_index) or interval_has_gap(end_index, path_end):
            continue
        if warmup[start_index : end_index + 1].any() or gap_flag[start_index : end_index + 1].any():
            continue
        if not np.isfinite(sequence[start_index : end_index + 1]).all():
            continue
        if not np.isfinite(close[end_index : path_end + 1]).all():
            continue
        if not np.isfinite(atr[end_index]) or atr[end_index] <= 0:
            continue
        target = (close[end_index + 1 : path_end + 1] - close[end_index]) / atr[end_index]
        examples[split].append(
            (
                sequence[start_index : end_index + 1].astype("float32"),
                target.astype("float32"),
                timestamp_ns[end_index],
                timestamp_ns[start_index],
                timestamp_ns[path_end],
                _z_normalize_rows(close[start_index : end_index + 1][None, :])[0],
            )
        )

    if not examples["train"] or len(examples["validation"]) < 120:
        raise ValueError(
            "The pilot requires train examples and at least 120 eligible validation days; "
            f"got train={len(examples['train'])}, validation={len(examples['validation'])}."
        )

    validation_examples = sorted(examples["validation"], key=lambda row: row[2])
    evaluation_start_ns = int(validation_examples[len(validation_examples) // 2][2])
    # Horizon purge: early-validation labels must end before the first held-out
    # evaluation query. This preserves a later untouched, chronological block.
    early_validation = [row for row in validation_examples if row[2] < evaluation_start_ns and row[4] < evaluation_start_ns]
    evaluation = [row for row in validation_examples if row[2] >= evaluation_start_ns]
    if len(early_validation) < 30 or len(evaluation) < 30:
        raise ValueError(
            "The purged early-validation and evaluation blocks each need at least 30 days; "
            f"got early={len(early_validation)}, evaluation={len(evaluation)}."
        )

    arrays: dict[str, np.ndarray] = {}
    symbol_key = symbol.replace("/", "")

    def store_examples(name: str, rows: list[tuple[np.ndarray, ...]]) -> None:
        arrays[f"{symbol_key}_{name}_x"] = np.stack([row[0] for row in rows]).astype("float32")
        arrays[f"{symbol_key}_{name}_y"] = np.stack([row[1] for row in rows]).astype("float32")
        arrays[f"{symbol_key}_{name}_times_ns"] = np.asarray([row[2] for row in rows], dtype="int64")
        arrays[f"{symbol_key}_{name}_window_starts_ns"] = np.asarray([row[3] for row in rows], dtype="int64")
        arrays[f"{symbol_key}_{name}_path_ends_ns"] = np.asarray([row[4] for row in rows], dtype="int64")
        arrays[f"{symbol_key}_{name}_shapes"] = np.stack([row[5] for row in rows]).astype("float32")

    store_examples("train", sorted(examples["train"], key=lambda row: row[2]))
    store_examples("early_val", early_validation)
    store_examples("eval", evaluation)

    # Retrieval candidates are every eligible hourly window, not just the
    # daily model queries. Values exported are z-normalized shape and ATR path.
    candidate_shapes: list[np.ndarray] = []
    candidate_paths: list[np.ndarray] = []
    candidate_times: list[int] = []
    for end_index in range(window - 1, len(data) - horizon):
        start_index = end_index - window + 1
        path_end = end_index + horizon
        timestamp = timestamps.iloc[end_index]
        if timestamp <= train_end:
            split_end = train_end
        elif timestamp <= validation_end:
            split_end = validation_end
        else:
            continue
        if timestamps.iloc[path_end] > split_end:
            continue
        if interval_has_gap(start_index, path_end):
            continue
        if warmup[end_index] or gap_flag[end_index]:
            continue
        if not np.isfinite(close[start_index : path_end + 1]).all():
            continue
        if not np.isfinite(atr[end_index]) or atr[end_index] <= 0:
            continue
        candidate_shapes.append(_z_normalize_rows(close[start_index : end_index + 1][None, :])[0])
        candidate_paths.append(
            ((close[end_index + 1 : path_end + 1] - close[end_index]) / atr[end_index]).astype("float32")
        )
        candidate_times.append(int(timestamp_ns[end_index]))
    if not candidate_shapes:
        raise ValueError(f"No complete gap-free analog candidates are available for {symbol}.")
    arrays[f"{symbol_key}_candidate_shapes"] = np.stack(candidate_shapes).astype("float32")
    arrays[f"{symbol_key}_candidate_paths"] = np.stack(candidate_paths).astype("float32")
    arrays[f"{symbol_key}_candidate_times_ns"] = np.asarray(candidate_times, dtype="int64")

    def date_summary(rows: list[tuple[np.ndarray, ...]]) -> dict[str, Any]:
        return {
            "count": len(rows),
            "start_utc": pd.Timestamp(rows[0][2], tz="UTC").isoformat(),
            "end_utc": pd.Timestamp(rows[-1][2], tz="UTC").isoformat(),
        }

    summary = {
        "train": date_summary(sorted(examples["train"], key=lambda row: row[2])),
        "early_validation": date_summary(early_validation),
        "evaluation": date_summary(evaluation),
        "hourly_retrieval_candidates": len(candidate_shapes),
        "evaluation_start_utc": pd.Timestamp(evaluation_start_ns, tz="UTC").isoformat(),
    }
    return arrays, summary


def export_fractal_pilot_dataset(
    output_path: Path,
    settings: Settings | None = None,
) -> tuple[Path, Path]:
    """Write one compressed NPZ and its hash-checked metadata outside Git."""
    settings = settings or get_settings()
    output_path = Path(output_path).expanduser().resolve()
    metadata_path = output_path.with_suffix(".metadata.json")
    try:
        output_path.relative_to(settings.project_root.resolve())
    except ValueError:
        pass
    else:
        raise ValueError("Private training exports must be written outside the project tree.")
    if output_path.suffix.casefold() != ".npz":
        raise ValueError("The private dataset export path must end in .npz.")
    if output_path.exists() or metadata_path.exists():
        raise FileExistsError("Refusing to overwrite an existing pilot export.")

    validation_cutoff = pd.Timestamp(settings.val_end, tz="UTC") + pd.Timedelta(days=1)
    data_version = dataset_version(settings)
    combined_arrays: dict[str, np.ndarray] = {}
    symbols: dict[str, Any] = {}
    for symbol in settings.symbols:
        features, effective_as_of, cutoff = load_analysis_features(
            symbol,
            settings.primary_timeframe,
            validation_cutoff,
            settings,
        )
        arrays, summary = _frame_arrays(symbol, features, settings)
        combined_arrays.update(arrays)
        symbols[symbol.replace("/", "")] = {
            **summary,
            "effective_as_of": effective_as_of.isoformat(),
            "export_cutoff_exclusive": cutoff.isoformat(),
        }

    output_path.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(output_path, **combined_arrays)
    digest = hashlib.sha256()
    with output_path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    try:
        commit = subprocess.run(
            ["git", "rev-parse", "HEAD"],
            cwd=settings.project_root,
            check=True,
            capture_output=True,
            text=True,
        ).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        commit = None

    metadata = {
        "schema_version": PILOT_SCHEMA_VERSION,
        "dataset_version": data_version,
        "project_commit": commit,
        "symbols": list(settings.symbols),
        "timeframe": settings.primary_timeframe,
        "query_hour_utc": QUERY_HOUR_UTC,
        "window_candles": WINDOW_CANDLES,
        "horizon_candles": HORIZON_CANDLES,
        "target": "future closes at steps 1..24 minus query close, divided by ATR14 at query",
        "target_start_step_zero_is_implicit": 0.0,
        "sequence_features": list(SEQUENCE_FEATURE_COLUMNS),
        "train_end_inclusive": settings.train_end,
        "validation_end_inclusive": settings.val_end,
        "locked_test_start": settings.test_start,
        "validation_calibration": "early chronological half, horizon-purged before evaluation start",
        "evaluation": "later chronological half of validation only",
        "symbols_summary": symbols,
        "retrieval_method": {
            "euclidean": "existing service rule: z-normalized close-window RMS; k=50; spacing=72 hourly bars",
            "dtw_sensitivity": f"rerank top {DTW_SHORTLIST_SIZE} Euclidean candidates with band radius {DTW_RADIUS}; k=50; spacing=72 hourly bars",
        },
        "units_sent": "dimensionless engineered feature values, z-normalized close shapes, and ATR-normalized future paths; no raw OHLCV",
        "max_compute_units": MAX_COMPUTE_UNITS,
        "bootstrap": {"replicates": EVAL_BOOTSTRAP_REPLICATES, "block_length_daily_queries": EVAL_BOOTSTRAP_BLOCK_DAYS},
        "npz_sha256": digest.hexdigest(),
        "npz_size_bytes": output_path.stat().st_size,
    }
    metadata_path.write_text(json.dumps(metadata, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return output_path, metadata_path


def package_colab_bundle(npz_path: Path, metadata_path: Path, bundle_path: Path) -> Path:
    """Bundle only engineered arrays, their sidecar, and the Colab runner."""
    settings = get_settings()
    bundle_path = Path(bundle_path).expanduser().resolve()
    try:
        bundle_path.relative_to(settings.project_root.resolve())
    except ValueError:
        pass
    else:
        raise ValueError("The Colab upload bundle must be written outside the project tree.")
    if bundle_path.suffix.casefold() != ".zip":
        raise ValueError("The Colab bundle path must end in .zip.")
    if bundle_path.exists():
        raise FileExistsError("Refusing to overwrite an existing Colab upload bundle.")
    npz_path = Path(npz_path).resolve()
    metadata_path = Path(metadata_path).resolve()
    runner_path = settings.project_root / "ml" / "fractal_path_colab.py"
    if not all(path.is_file() for path in (npz_path, metadata_path, runner_path)):
        raise FileNotFoundError("The private export, sidecar, and Colab runner must all exist.")
    output_hash = hashlib.sha256(npz_path.read_bytes()).hexdigest()
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    if metadata.get("npz_sha256") != output_hash:
        raise ValueError("The private export and metadata hash do not match.")
    bundle_path.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(bundle_path, "x", compression=zipfile.ZIP_DEFLATED) as bundle:
        bundle.write(npz_path, arcname="fractal_path_pilot.npz")
        bundle.write(metadata_path, arcname="fractal_path_pilot.metadata.json")
        bundle.write(runner_path, arcname="fractal_path_colab.py")
    return bundle_path


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Export engineered-only train/validation fractal pilot data."
    )
    parser.add_argument("--output", required=True, type=Path, help="New private .npz path outside the project tree.")
    parser.add_argument("--bundle-output", type=Path, help="Optional private .zip bundle for the approved Colab notebook.")
    arguments = parser.parse_args()
    npz_path, metadata_path = export_fractal_pilot_dataset(arguments.output)
    print(f"Engineered NPZ: {npz_path}")
    print(f"Metadata: {metadata_path}")
    print("The export contains no raw OHLCV and is capped at validation end.")
    if arguments.bundle_output is not None:
        bundle_path = package_colab_bundle(npz_path, metadata_path, arguments.bundle_output)
        print(f"Colab upload bundle: {bundle_path}")


if __name__ == "__main__":
    main()
