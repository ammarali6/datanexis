import ast
from pathlib import Path

import numpy as np
import pandas as pd

from app.core.config import get_settings
from ml.features import ML_FEATURE_COLUMNS
from ml.final_evaluation import (
    _test_months,
    build_final_test_candidates,
)


def _settings():
    settings = get_settings()
    return settings.model_copy(
        update={
            "test_start": "2025-07-01",
            "test_end": "2025-07-03",
        }
    )


def _synthetic_test_features():
    timestamps = pd.date_range(
        "2025-06-30",
        "2025-07-03 23:00:00",
        freq="h",
        tz="UTC",
    )
    index = np.arange(len(timestamps), dtype="float64")
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "source": "synthetic",
            "close": 100 + index,
            "is_warmup": False,
            "gap_in_lookback": False,
        }
    )


def test_final_test_candidates_are_labeled_only_inside_locked_window(monkeypatch):
    settings = _settings()
    monkeypatch.setattr(
        "ml.final_evaluation.build_ml_features",
        lambda data, active_settings: pd.DataFrame(
            0.0,
            index=data.index,
            columns=ML_FEATURE_COLUMNS,
        ),
    )

    candidates = build_final_test_candidates(
        _synthetic_test_features(),
        settings,
    )

    assert len(candidates) == 68
    timestamps = pd.to_datetime(candidates["timestamp"], utc=True)
    assert timestamps.min() == pd.Timestamp("2025-07-01T00:00:00Z")
    assert timestamps.max() == pd.Timestamp("2025-07-03T19:00:00Z")
    assert candidates["y"].eq(1).all()


def test_final_test_candidates_reject_rows_after_cutoff(monkeypatch):
    settings = _settings()
    features = _synthetic_test_features()
    features.loc[len(features)] = {
        **features.iloc[-1].to_dict(),
        "timestamp": pd.Timestamp("2025-07-04T00:00:00Z"),
    }
    monkeypatch.setattr(
        "ml.final_evaluation.build_ml_features",
        lambda data, active_settings: pd.DataFrame(
            0.0,
            index=data.index,
            columns=ML_FEATURE_COLUMNS,
        ),
    )

    try:
        build_final_test_candidates(features, settings)
    except ValueError as error:
        assert "after the locked test end" in str(error)
    else:
        raise AssertionError("Rows after the locked test end must be rejected.")


def test_final_evaluation_invokes_locked_split_once():
    project_root = Path(__file__).resolve().parents[2]
    source = (project_root / "ml" / "final_evaluation.py").read_text(
        encoding="utf-8"
    )
    tree = ast.parse(source)
    calls = [
        node
        for node in ast.walk(tree)
        if isinstance(node, ast.Call)
        and isinstance(node.func, ast.Name)
        and node.func.id == "final_test_split"
    ]

    assert len(calls) == 1


def test_final_test_months_match_configured_window():
    assert _test_months(_settings()) == ["2025-07"]
