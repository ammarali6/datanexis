import hashlib
import json

import numpy as np
import pytest

from ml.fractal_path_colab import (
    _load_symbol_data,
    require_colab_runtime,
    run_pilot,
    validate_export,
)


def _write_export(tmp_path):
    arrays = {}
    for symbol in ("BTCUSDT", "ETHUSDT"):
        prefix = f"{symbol}_"
        for split, day in (("train", "2024-06-01"), ("early_val", "2024-07-01"), ("eval", "2024-08-01")):
            timestamp = np.datetime64(day, "D").astype("datetime64[ns]").astype("int64") + 11 * 3_600_000_000_000
            arrays[f"{prefix}{split}_x"] = np.zeros((1, 48, 9), dtype="float32")
            arrays[f"{prefix}{split}_y"] = np.zeros((1, 24), dtype="float32")
            arrays[f"{prefix}{split}_times_ns"] = np.asarray([timestamp], dtype="int64")
            arrays[f"{prefix}{split}_window_starts_ns"] = np.asarray([timestamp - 47 * 3_600_000_000_000], dtype="int64")
            arrays[f"{prefix}{split}_path_ends_ns"] = np.asarray([timestamp + 24 * 3_600_000_000_000], dtype="int64")
            arrays[f"{prefix}{split}_shapes"] = np.zeros((1, 48), dtype="float32")
        arrays[f"{prefix}candidate_shapes"] = np.zeros((1, 48), dtype="float32")
        arrays[f"{prefix}candidate_paths"] = np.zeros((1, 24), dtype="float32")
        arrays[f"{prefix}candidate_times_ns"] = np.asarray(
            [np.datetime64("2024-05-01", "D").astype("datetime64[ns]").astype("int64")],
            dtype="int64",
        )
    npz_path = tmp_path / "engineered.npz"
    np.savez_compressed(npz_path, **arrays)
    metadata = {
        "schema_version": "fractal-path-pilot-v1",
        "dataset_version": "synthetic",
        "symbols": ["BTC/USDT", "ETH/USDT"],
        "sequence_features": [f"feature_{index}" for index in range(9)],
        "window_candles": 48,
        "horizon_candles": 24,
        "max_compute_units": 15.0,
        "units_sent": "engineered arrays only; no raw OHLCV",
        "train_end_inclusive": "2024-06-30",
        "validation_end_inclusive": "2025-06-30",
        "locked_test_start": "2025-07-01",
        "npz_sha256": hashlib.sha256(npz_path.read_bytes()).hexdigest(),
    }
    metadata_path = tmp_path / "engineered.metadata.json"
    metadata_path.write_text(json.dumps(metadata), encoding="utf-8")
    return npz_path, metadata_path


def test_export_hash_is_verified_and_both_symbols_are_allowed(tmp_path):
    npz_path, metadata_path = _write_export(tmp_path)

    metadata = validate_export(npz_path, metadata_path)
    btc = _load_symbol_data(npz_path, metadata, "BTCUSDT")
    eth = _load_symbol_data(npz_path, metadata, "ETHUSDT")

    assert btc["BTCUSDT_train_x"].shape == (1, 48, 9)
    assert eth["ETHUSDT_eval_y"].shape == (1, 24)


def test_export_hash_mismatch_fails_closed(tmp_path):
    npz_path, metadata_path = _write_export(tmp_path)
    npz_path.write_bytes(npz_path.read_bytes() + b"changed")

    with pytest.raises(ValueError, match="SHA-256"):
        validate_export(npz_path, metadata_path)


def test_training_requires_job_approval_before_output_or_runtime(tmp_path):
    output_dir = tmp_path / "not-created"

    with pytest.raises(RuntimeError, match="(?i)this specific fractal pilot is not approved"):
        run_pilot(
            tmp_path / "missing.npz",
            tmp_path / "missing.json",
            output_dir,
            owner_approved=False,
            available_units=199.98,
            observed_units_per_hour=0.08,
        )

    assert not output_dir.exists()


def test_training_runner_refuses_non_colab_runtime():
    with pytest.raises(RuntimeError, match="restricted to Google Colab"):
        require_colab_runtime()
