import hashlib
import json

import numpy as np
import pandas as pd
import pytest

from ml.daily_bias_colab import (
    expected_calibration_error,
    paired_brier_difference_interval,
    require_colab_runtime,
    train_and_evaluate,
    validate_export,
    validation_calibration_split,
)


def test_validation_split_is_chronological_and_disjoint():
    frame = pd.DataFrame(
        {
            "day": pd.date_range("2024-07-01", periods=120, freq="D"),
            "target_bullish": np.arange(120) % 2,
        }
    )

    calibration, evaluation = validation_calibration_split(frame)

    assert len(calibration) == len(evaluation) == 60
    assert calibration["day"].max() < evaluation["day"].min()


def test_expected_calibration_error_and_paired_bootstrap_are_deterministic():
    labels = np.tile(np.array([0, 1], dtype="int8"), 30)
    calibrated = np.where(labels == 1, 0.8, 0.2)
    base_rate_baseline = np.full(len(labels), 0.5)

    assert expected_calibration_error(labels, calibrated) == pytest.approx(0.2)
    first = paired_brier_difference_interval(
        labels, calibrated, base_rate_baseline, seed=42
    )
    second = paired_brier_difference_interval(
        labels, calibrated, base_rate_baseline, seed=42
    )

    assert first == second
    assert first["high"] < 0


def test_export_validator_rejects_any_locked_test_date(tmp_path):
    columns = [
        "symbol",
        "dataset_version",
        "day",
        "split",
        "prior_return_1d",
        "prior_return_3d",
        "prior_return_7d",
        "prior_volatility_14d_pct",
        "prior_day_range_pct",
        "prior_day_direction",
        "weekday_number",
        "month_number",
        "target_bullish",
    ]
    row = ["BTC/USDT", "synthetic", "2025-07-01", "validation", *([0.0] * 8), 1]
    csv_path = tmp_path / "daily_bias.csv"
    metadata_path = tmp_path / "daily_bias.metadata.json"
    pd.DataFrame([row], columns=columns).to_csv(csv_path, index=False)
    metadata_path.write_text(
        json.dumps(
            {
                "csv_sha256": hashlib.sha256(csv_path.read_bytes()).hexdigest(),
                "dataset_version": "synthetic",
                "validation_end_inclusive": "2025-06-30",
                "locked_test_start": "2025-07-01",
            }
        ),
        encoding="utf-8",
    )

    with pytest.raises(ValueError, match="beyond the validation period"):
        validate_export(csv_path, metadata_path)


def test_colab_training_runner_refuses_non_colab_environments():
    with pytest.raises(RuntimeError, match="restricted to Google Colab"):
        require_colab_runtime()


def test_training_requires_job_specific_approval_before_touching_output(tmp_path):
    output_dir = tmp_path / "must_not_be_created"

    with pytest.raises(RuntimeError, match="this specific job is approved"):
        train_and_evaluate(pd.DataFrame(), {}, output_dir)

    assert not output_dir.exists()
