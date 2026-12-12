"""Seeded, capped Colab runner for the approved fractal-path pilot.

This module contains no data loader and cannot access project datasets. It only
accepts the hash-checked, engineered-only NPZ prepared by ``ml.fractal_pilot``.
"""

from __future__ import annotations

import hashlib
import json
import math
import random
import time
from pathlib import Path
from typing import Any

import numpy as np


SEED = 42
MAX_COMPUTE_UNITS = 15.0
RESERVED_COMPUTE_UNITS = 2.0
MAX_TRAINING_SECONDS = 2 * 60 * 60
BOOTSTRAP_REPLICATES = 2000
BOOTSTRAP_BLOCK_DAYS = 7
HOURS_NS = 3_600_000_000_000
WINDOW_CANDLES = 48
HORIZON_CANDLES = 24
MIN_ANALOG_SPACING_HOURS = WINDOW_CANDLES + HORIZON_CANDLES
ANALOG_K = 50
DTW_SHORTLIST_SIZE = 200
DTW_RADIUS = 5


def require_colab_runtime() -> None:
    try:
        import google.colab  # noqa: F401
    except ImportError as error:
        raise RuntimeError("Fractal pilot training is restricted to Google Colab.") from error


def _sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with Path(path).open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def validate_export(npz_path: Path, metadata_path: Path) -> dict[str, Any]:
    npz_path = Path(npz_path)
    metadata_path = Path(metadata_path)
    metadata = json.loads(metadata_path.read_text(encoding="utf-8"))
    if metadata.get("schema_version") != "fractal-path-pilot-v1":
        raise ValueError("Unsupported fractal pilot export schema.")
    if _sha256(npz_path) != metadata.get("npz_sha256"):
        raise ValueError("The engineered dataset SHA-256 does not match its metadata.")
    if metadata.get("window_candles") != WINDOW_CANDLES or metadata.get("horizon_candles") != HORIZON_CANDLES:
        raise ValueError("The export does not match the approved 48/24 pilot.")
    if metadata.get("max_compute_units") != MAX_COMPUTE_UNITS:
        raise ValueError("The export's compute-unit cap differs from this runner.")
    if metadata.get("units_sent", "").find("no raw OHLCV") < 0:
        raise ValueError("The export does not affirm its engineered-only boundary.")
    return metadata


def _load_symbol_data(npz_path: Path, metadata: dict[str, Any], symbol_key: str) -> dict[str, np.ndarray]:
    prefix = f"{symbol_key}_"
    allowed_names = {
        f"{prefix}{split}_{suffix}"
        for split in ("train", "early_val", "eval")
        for suffix in ("x", "y", "times_ns", "window_starts_ns", "path_ends_ns", "shapes")
    }
    allowed_names.update(
        {
            f"{prefix}candidate_shapes",
            f"{prefix}candidate_paths",
            f"{prefix}candidate_times_ns",
        }
    )
    all_allowed = set()
    for configured_symbol in metadata["symbols"]:
        other_prefix = f"{configured_symbol.replace('/', '')}_"
        all_allowed.update(
            f"{other_prefix}{split}_{suffix}"
            for split in ("train", "early_val", "eval")
            for suffix in ("x", "y", "times_ns", "window_starts_ns", "path_ends_ns", "shapes")
        )
        all_allowed.update(
            {
                f"{other_prefix}candidate_shapes",
                f"{other_prefix}candidate_paths",
                f"{other_prefix}candidate_times_ns",
            }
        )
    with np.load(npz_path, allow_pickle=False) as source:
        names = set(source.files)
        if not names.issubset(all_allowed):
            raise ValueError("The export contains unexpected fields; refusing to train.")
        arrays = {name: source[name] for name in sorted(allowed_names.intersection(names))}
    expected_features = len(metadata["sequence_features"])
    for split in ("train", "early_val", "eval"):
        x = arrays[f"{prefix}{split}_x"]
        y = arrays[f"{prefix}{split}_y"]
        shape = arrays[f"{prefix}{split}_shapes"]
        times = arrays[f"{prefix}{split}_times_ns"]
        starts = arrays[f"{prefix}{split}_window_starts_ns"]
        ends = arrays[f"{prefix}{split}_path_ends_ns"]
        count = len(x)
        if x.shape != (count, WINDOW_CANDLES, expected_features):
            raise ValueError(f"Invalid {split} sequence shape for {symbol_key}.")
        if y.shape != (count, HORIZON_CANDLES) or shape.shape != (count, WINDOW_CANDLES):
            raise ValueError(f"Invalid {split} target/shape arrays for {symbol_key}.")
        if any(len(values) != count for values in (times, starts, ends)):
            raise ValueError(f"Invalid {split} timestamps for {symbol_key}.")
        if not all(np.isfinite(values).all() for values in (x, y, shape)):
            raise ValueError(f"Non-finite values in {split} export for {symbol_key}.")

    train_end = np.datetime64(metadata["train_end_inclusive"], "D").astype("datetime64[ns]").astype("int64") + 24 * HOURS_NS - 1
    validation_end = np.datetime64(metadata["validation_end_inclusive"], "D").astype("datetime64[ns]").astype("int64") + 24 * HOURS_NS - 1
    locked_start = np.datetime64(metadata["locked_test_start"], "D").astype("datetime64[ns]").astype("int64")
    if arrays[f"{prefix}train_times_ns"].max() > train_end or arrays[f"{prefix}train_path_ends_ns"].max() > train_end:
        raise ValueError("Training dates or paths cross the training boundary.")
    for split in ("early_val", "eval"):
        if arrays[f"{prefix}{split}_times_ns"].min() <= train_end:
            raise ValueError("Validation queries overlap the training period.")
        if arrays[f"{prefix}{split}_path_ends_ns"].max() > validation_end:
            raise ValueError("Validation paths cross val_end.")
        if (arrays[f"{prefix}{split}_times_ns"] >= locked_start).any():
            raise ValueError("The export includes a locked-test query.")
    if arrays[f"{prefix}early_val_path_ends_ns"].max() >= arrays[f"{prefix}eval_times_ns"].min():
        raise ValueError("The early-validation horizon was not purged before evaluation.")

    candidates = arrays[f"{prefix}candidate_times_ns"]
    candidate_paths = arrays[f"{prefix}candidate_paths"]
    if candidate_paths.shape != (len(candidates), HORIZON_CANDLES):
        raise ValueError(f"Invalid retrieval candidates for {symbol_key}.")
    if candidates.max() + HORIZON_CANDLES * HOURS_NS > validation_end:
        raise ValueError("An analog path extends beyond the validation boundary.")
    if candidates.max() >= locked_start:
        raise ValueError("The export includes a locked-test analog candidate.")
    candidate_ends = candidates + HORIZON_CANDLES * HOURS_NS
    if ((candidates <= train_end) & (candidate_ends > train_end)).any():
        raise ValueError("An analog path crosses the training boundary.")
    return arrays


def _pinball_loss(torch: Any, prediction: Any, target: Any, quantiles: Any) -> Any:
    error = target.unsqueeze(-1) - prediction
    quantile = quantiles.view(1, 1, -1)
    return torch.maximum(quantile * error, (quantile - 1.0) * error).mean()


def _build_model(torch: Any, feature_count: int) -> Any:
    nn = torch.nn

    class CompactPathCNN(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.encoder = nn.Sequential(
                nn.Conv1d(feature_count, 32, kernel_size=5, padding=2),
                nn.GELU(),
                nn.Conv1d(32, 32, kernel_size=3, padding=1),
                nn.GELU(),
                nn.AdaptiveAvgPool1d(1),
                nn.Flatten(),
                nn.Linear(32, HORIZON_CANDLES * 3),
            )

        def forward(self, values: Any) -> Any:
            raw = self.encoder(values.transpose(1, 2))
            return raw.reshape(-1, HORIZON_CANDLES, 3).sort(dim=-1).values

    return CompactPathCNN()


def _dtw_distance(left: np.ndarray, right: np.ndarray, radius: int) -> float:
    length = len(left)
    costs = np.full((length + 1, length + 1), np.inf, dtype="float64")
    counts = np.zeros((length + 1, length + 1), dtype="int32")
    costs[0, 0] = 0.0
    for i in range(1, length + 1):
        for j in range(max(1, i - radius), min(length, i + radius) + 1):
            predecessors = (
                (costs[i - 1, j], counts[i - 1, j]),
                (costs[i, j - 1], counts[i, j - 1]),
                (costs[i - 1, j - 1], counts[i - 1, j - 1]),
            )
            cost, count = min(predecessors, key=lambda item: item[0])
            costs[i, j] = cost + float(left[i - 1] - right[j - 1]) ** 2
            counts[i, j] = count + 1
    return math.sqrt(float(costs[length, length]) / max(1, int(counts[length, length])))


def _select_spaced(order: np.ndarray, candidate_times: np.ndarray, limit: int) -> np.ndarray:
    selected: list[int] = []
    spacing_ns = MIN_ANALOG_SPACING_HOURS * HOURS_NS
    for position in order:
        index = int(position)
        timestamp = int(candidate_times[index])
        if all(abs(timestamp - int(candidate_times[prior])) >= spacing_ns for prior in selected):
            selected.append(index)
            if len(selected) == limit:
                break
    return np.asarray(selected, dtype="int64")


def _retrieve_paths(
    query_shapes: np.ndarray,
    query_window_starts: np.ndarray,
    candidate_shapes: np.ndarray,
    candidate_paths: np.ndarray,
    candidate_times: np.ndarray,
) -> tuple[np.ndarray, np.ndarray, list[int], list[int]]:
    euclidean_paths: list[np.ndarray] = []
    dtw_paths: list[np.ndarray] = []
    euclidean_counts: list[int] = []
    dtw_counts: list[int] = []
    for query, window_start in zip(query_shapes, query_window_starts):
        # Mirror the existing Fractal Finder eligibility: a candidate path's
        # final bar timestamp is strictly before the query window starts.
        allowed = candidate_times + HORIZON_CANDLES * HOURS_NS < int(window_start)
        indices = np.flatnonzero(allowed)
        if not len(indices):
            euclidean_paths.append(np.full(HORIZON_CANDLES, np.nan))
            dtw_paths.append(np.full(HORIZON_CANDLES, np.nan))
            euclidean_counts.append(0)
            dtw_counts.append(0)
            continue
        distances = np.sqrt(np.mean((candidate_shapes[indices] - query[None, :]) ** 2, axis=1))
        euclidean_order = indices[np.argsort(distances, kind="stable")]
        euclidean_selected = _select_spaced(euclidean_order, candidate_times, ANALOG_K)
        euclidean_counts.append(len(euclidean_selected))
        euclidean_paths.append(
            np.median(candidate_paths[euclidean_selected], axis=0)
            if len(euclidean_selected)
            else np.full(HORIZON_CANDLES, np.nan)
        )

        shortlist = euclidean_order[:DTW_SHORTLIST_SIZE]
        dtw_scores = np.asarray(
            [_dtw_distance(query, candidate_shapes[index], DTW_RADIUS) for index in shortlist],
            dtype="float64",
        )
        dtw_order = shortlist[np.argsort(dtw_scores, kind="stable")]
        dtw_selected = _select_spaced(dtw_order, candidate_times, ANALOG_K)
        dtw_counts.append(len(dtw_selected))
        dtw_paths.append(
            np.median(candidate_paths[dtw_selected], axis=0)
            if len(dtw_selected)
            else np.full(HORIZON_CANDLES, np.nan)
        )
    return (
        np.asarray(euclidean_paths, dtype="float32"),
        np.asarray(dtw_paths, dtype="float32"),
        euclidean_counts,
        dtw_counts,
    )


def _moving_block_indices(sample_count: int, rng: np.random.Generator) -> np.ndarray:
    blocks = int(math.ceil(sample_count / BOOTSTRAP_BLOCK_DAYS))
    starts = rng.integers(0, sample_count - BOOTSTRAP_BLOCK_DAYS + 1, size=blocks)
    values = np.concatenate(
        [np.arange(start, start + BOOTSTRAP_BLOCK_DAYS) for start in starts]
    )
    return values[:sample_count]


def _paired_mae_interval(
    model_errors: np.ndarray,
    baseline_errors: np.ndarray,
    *,
    seed: int,
) -> dict[str, float]:
    differences = model_errors - baseline_errors
    if len(differences) < BOOTSTRAP_BLOCK_DAYS:
        raise ValueError("The paired moving-block bootstrap needs at least seven queries.")
    rng = np.random.default_rng(seed)
    values = np.empty(BOOTSTRAP_REPLICATES, dtype="float64")
    for replicate in range(BOOTSTRAP_REPLICATES):
        values[replicate] = differences[_moving_block_indices(len(differences), rng)].mean()
    low, high = np.quantile(values, [0.025, 0.975])
    return {"mean_difference_model_minus_baseline": float(differences.mean()), "ci95_low": float(low), "ci95_high": float(high)}


def _fit_symbol(
    torch: Any,
    arrays: dict[str, np.ndarray],
    symbol_key: str,
    *,
    device: Any,
    deadline: float,
    seed: int,
) -> tuple[dict[str, Any], dict[str, Any] | None]:
    prefix = f"{symbol_key}_"
    train_x = arrays[f"{prefix}train_x"].astype("float32")
    train_y = arrays[f"{prefix}train_y"].astype("float32")
    early_x = arrays[f"{prefix}early_val_x"].astype("float32")
    early_y = arrays[f"{prefix}early_val_y"].astype("float32")
    eval_x = arrays[f"{prefix}eval_x"].astype("float32")
    eval_y = arrays[f"{prefix}eval_y"].astype("float32")

    # The feature scaler sees training windows only.
    means = train_x.mean(axis=(0, 1), keepdims=True)
    scales = train_x.std(axis=(0, 1), keepdims=True)
    scales = np.where(scales > 1e-8, scales, 1.0)
    train_x = (train_x - means) / scales
    early_x = (early_x - means) / scales
    eval_x = (eval_x - means) / scales

    model = _build_model(torch, train_x.shape[-1]).to(device)
    optimizer = torch.optim.Adam(model.parameters(), lr=1e-3)
    quantiles = torch.tensor([0.25, 0.5, 0.75], dtype=torch.float32, device=device)
    train_x_t = torch.as_tensor(train_x, device=device)
    train_y_t = torch.as_tensor(train_y, device=device)
    early_x_t = torch.as_tensor(early_x, device=device)
    early_y_t = torch.as_tensor(early_y, device=device)
    best_state = None
    best_validation_loss = float("inf")
    best_epoch = 0
    stale_epochs = 0
    rng = np.random.default_rng(seed)
    epochs_completed = 0

    for epoch in range(1, 41):
        if time.monotonic() >= deadline:
            break
        model.train()
        order = rng.permutation(len(train_x_t))
        epoch_loss = 0.0
        seen = 0
        for start in range(0, len(order), 128):
            if time.monotonic() >= deadline:
                break
            batch_indices = torch.as_tensor(order[start : start + 128], device=device)
            batch_x = train_x_t[batch_indices]
            batch_y = train_y_t[batch_indices]
            optimizer.zero_grad(set_to_none=True)
            prediction = model(batch_x)
            loss = _pinball_loss(torch, prediction, batch_y, quantiles)
            loss.backward()
            optimizer.step()
            epoch_loss += float(loss.detach().cpu()) * len(batch_indices)
            seen += len(batch_indices)
        if seen != len(order):
            break
        epochs_completed = epoch

        model.eval()
        with torch.no_grad():
            validation_loss = float(
                _pinball_loss(torch, model(early_x_t), early_y_t, quantiles).cpu()
            )
        if validation_loss < best_validation_loss - 1e-6:
            best_validation_loss = validation_loss
            best_epoch = epoch
            best_state = {key: value.detach().cpu().clone() for key, value in model.state_dict().items()}
            stale_epochs = 0
        else:
            stale_epochs += 1
        if stale_epochs >= 5:
            break

    if best_state is None:
        raise TimeoutError(f"The Colab time guard stopped {symbol_key} before one epoch completed.")
    model.load_state_dict(best_state)
    model.eval()
    with torch.no_grad():
        predicted_quantiles = model(torch.as_tensor(eval_x, device=device)).cpu().numpy()
    predicted_median = predicted_quantiles[:, :, 1]

    euclidean, dtw, euclidean_counts, dtw_counts = _retrieve_paths(
        arrays[f"{prefix}eval_shapes"],
        arrays[f"{prefix}eval_window_starts_ns"],
        arrays[f"{prefix}candidate_shapes"],
        arrays[f"{prefix}candidate_paths"],
        arrays[f"{prefix}candidate_times_ns"],
    )
    valid = np.isfinite(euclidean).all(axis=1) & np.isfinite(dtw).all(axis=1)
    if valid.sum() < 30:
        raise ValueError(f"Only {int(valid.sum())} evaluation queries have complete baselines for {symbol_key}.")
    target = eval_y[valid]
    model_median = predicted_median[valid]
    euclidean = euclidean[valid]
    dtw = dtw[valid]
    model_errors = np.mean(np.abs(model_median - target), axis=1)
    euclidean_errors = np.mean(np.abs(euclidean - target), axis=1)
    dtw_errors = np.mean(np.abs(dtw - target), axis=1)
    low = predicted_quantiles[valid, :, 0]
    high = predicted_quantiles[valid, :, 2]
    coverage = float(((target >= low) & (target <= high)).mean())
    interval_width = float((high - low).mean())
    model_vs_euclidean = _paired_mae_interval(model_errors, euclidean_errors, seed=seed)
    model_vs_dtw = _paired_mae_interval(model_errors, dtw_errors, seed=seed + 1)
    retained = (
        len(target) >= 30
        and model_vs_euclidean["ci95_high"] < 0.0
        and 0.40 <= coverage <= 0.60
    )
    metrics = {
        "symbol": symbol_key,
        "status": "evaluated",
        "training_examples": int(len(train_x)),
        "early_validation_examples": int(len(early_x)),
        "evaluation_queries": int(len(target)),
        "queries_without_complete_baseline": int(len(eval_y) - len(target)),
        "epochs_completed": epochs_completed,
        "best_epoch": best_epoch,
        "best_early_validation_pinball_loss": best_validation_loss,
        "evaluation_path_mae_atr": {
            "cnn_quantile_median": float(model_errors.mean()),
            "euclidean_k50_median": float(euclidean_errors.mean()),
            "dtw_shortlist200_radius5_k50_median": float(dtw_errors.mean()),
        },
        "paired_block_bootstrap_model_minus_baseline_mae_atr": {
            "vs_euclidean": model_vs_euclidean,
            "vs_dtw_sensitivity": model_vs_dtw,
        },
        "cnn_central_50pct_path_interval": {
            "pointwise_coverage": coverage,
            "mean_width_atr": interval_width,
            "retention_range": [0.40, 0.60],
        },
        "retrieval_candidate_count": {
            "euclidean_mean": float(np.mean(np.asarray(euclidean_counts)[valid])),
            "dtw_mean": float(np.mean(np.asarray(dtw_counts)[valid])),
        },
        "retained_for_further_review": bool(retained),
        "model_state_dict": best_state if retained else None,
    }
    return metrics, best_state if retained else None


def run_pilot(
    npz_path: Path,
    metadata_path: Path,
    output_dir: Path,
    *,
    owner_approved: bool,
    available_units: float,
    observed_units_per_hour: float,
    maximum_compute_units: float = MAX_COMPUTE_UNITS,
    maximum_runtime_seconds: int = MAX_TRAINING_SECONDS,
    require_gpu: bool = False,
) -> dict[str, Any]:
    """Train/evaluate the two-symbol pilot inside Colab under the approved cap."""
    if not owner_approved:
        raise RuntimeError("This specific fractal pilot is not approved for execution.")
    if maximum_compute_units <= 0 or maximum_compute_units > MAX_COMPUTE_UNITS:
        raise ValueError("The requested compute-unit cap exceeds the approved 15-unit limit.")
    if available_units < maximum_compute_units:
        raise RuntimeError("The Colab balance is below the approved pilot cap; no run was started.")
    if observed_units_per_hour <= 0:
        raise ValueError("Enter the positive Colab rate shown for this runtime.")
    if maximum_runtime_seconds <= 0:
        raise ValueError("The training time limit must be positive.")
    if observed_units_per_hour * maximum_runtime_seconds / 3600 + RESERVED_COMPUTE_UNITS > maximum_compute_units:
        raise ValueError("The observed Colab rate and time limit cannot fit the 15-unit cap.")

    require_colab_runtime()
    metadata = validate_export(Path(npz_path), Path(metadata_path))
    output_dir = Path(output_dir)
    if output_dir.exists() and any(output_dir.iterdir()):
        raise FileExistsError("Refusing to overwrite an existing Colab pilot result directory.")
    output_dir.mkdir(parents=True, exist_ok=True)

    import torch

    if torch.cuda.is_available():
        raise RuntimeError("This bounded pilot is CPU-only; select a standard CPU runtime to keep the rate low.")
    if require_gpu and not torch.cuda.is_available():
        raise RuntimeError("The approved GPU runtime is unavailable; no model was trained.")
    seed = int(SEED)
    random.seed(seed)
    np.random.seed(seed)
    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)
    if hasattr(torch.backends, "cudnn"):
        torch.backends.cudnn.deterministic = True
        torch.backends.cudnn.benchmark = False
    if hasattr(torch, "use_deterministic_algorithms"):
        torch.use_deterministic_algorithms(True, warn_only=True)
    # This pilot is intentionally CPU-only; a GPU runtime would change the
    # displayed rate without materially helping this small two-symbol fit.
    device = torch.device("cpu")
    deadline = time.monotonic() + min(maximum_runtime_seconds, MAX_TRAINING_SECONDS)
    started = time.time()

    symbol_results: list[dict[str, Any]] = []
    retained_states: dict[str, Any] = {}
    for symbol_key in ("BTCUSDT", "ETHUSDT"):
        arrays = _load_symbol_data(Path(npz_path), metadata, symbol_key)
        result, retained_state = _fit_symbol(
            torch,
            arrays,
            symbol_key,
            device=device,
            deadline=deadline,
            seed=seed,
        )
        state = result.pop("model_state_dict")
        if retained_state is not None and state is not None:
            retained_states[symbol_key] = state
        symbol_results.append(result)
        if time.monotonic() >= deadline and symbol_key != "ETHUSDT":
            raise TimeoutError("The Colab time cap expired before both symbols completed.")

    report = {
        "schema_version": "fractal-path-pilot-result-v1",
        "run_id": time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(started)),
        "dataset_version": metadata["dataset_version"],
        "project_commit": metadata.get("project_commit"),
        "seed": seed,
        "device": str(device),
        "torch_version": torch.__version__,
        "numpy_version": np.__version__,
        "colab_units_per_hour_observed": observed_units_per_hour,
        "colab_units_available_at_start": available_units,
        "compute_units_cap": maximum_compute_units,
        "reserved_compute_units": RESERVED_COMPUTE_UNITS,
        "runtime_cap_seconds": min(maximum_runtime_seconds, MAX_TRAINING_SECONDS),
        "elapsed_seconds": round(time.time() - started, 3),
        "training_runtime_units_estimate": round(observed_units_per_hour * (time.time() - started) / 3600, 4),
        "input_dataset_sha256": metadata["npz_sha256"],
        "input_splits_by_symbol": metadata["symbols_summary"],
        "sequence_features": metadata["sequence_features"],
        "model": {
            "architecture": "two Conv1d(32) layers, global mean pooling, 24-step q25/q50/q75 outputs",
            "optimizer": "Adam",
            "learning_rate": 0.001,
            "batch_size": 128,
            "maximum_epochs": 40,
            "early_stopping": "early validation pinball loss, patience 5",
            "scaler_fit": "training windows only",
        },
        "evaluation": {
            "metrics": "ATR-normalized 24-step path MAE; paired moving-block bootstrap 95% CI",
            "bootstrap_replicates": BOOTSTRAP_REPLICATES,
            "block_length_daily_queries": BOOTSTRAP_BLOCK_DAYS,
            "euclidean_baseline": "z-normalized close-window RMS; k=50; 72-hour candidate spacing",
            "dtw_sensitivity": f"top {DTW_SHORTLIST_SIZE} Euclidean candidates reranked by banded DTW radius {DTW_RADIUS}; k=50",
            "retention_rule": "CNN median path must beat Euclidean baseline with paired 95% CI upper bound below zero and 40%-60% central interval coverage; otherwise no weights retained",
            "evaluation_period": "later chronological half of validation, after a purged early-validation early-stopping block",
        },
        "symbols": symbol_results,
        "locked_test_accessed": False,
        "raw_ohlcv_uploaded": False,
    }
    report_path = output_dir / "fractal_path_pilot_metrics.json"
    report_path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    if retained_states:
        weights_path = output_dir / "fractal_path_pilot_candidate_weights.pt"
        torch.save(retained_states, weights_path)
        report["candidate_weights_file"] = weights_path.name
        report["candidate_weights_sha256"] = _sha256(weights_path)
        report_path.write_text(json.dumps(report, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    return report
