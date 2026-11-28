import pandas as pd

from app.core.config import get_settings
from ml.splits import get_split


def _dataset(settings):
    horizon = settings.label_horizon_candles
    timestamps = pd.date_range(
        settings.backfill_start,
        settings.test_end,
        freq="D",
        tz="UTC",
    )
    return pd.DataFrame(
        {
            "timestamp": timestamps[:-horizon],
            "label_window_end": timestamps[horizon:],
            "source_index": range(len(timestamps) - horizon),
            "y": [index % 2 for index in range(len(timestamps) - horizon)],
        }
    )


def test_chronological_splits_are_disjoint_and_purged():
    settings = get_settings()
    data = _dataset(settings)
    train = get_split(data, "train", settings)
    validation = get_split(data, "validation", settings)
    test = get_split(data, "test", settings)

    assert train["timestamp"].max() < validation["timestamp"].min()
    assert validation["timestamp"].max() < test["timestamp"].min()
    assert set(train["source_index"]).isdisjoint(validation["source_index"])
    assert set(train["source_index"]).isdisjoint(test["source_index"])
    assert set(validation["source_index"]).isdisjoint(test["source_index"])

    horizon = settings.label_horizon_candles
    assert validation["source_index"].min() - train["source_index"].max() > horizon
    assert test["source_index"].min() - validation["source_index"].max() > horizon


def test_no_label_window_crosses_a_split_boundary():
    settings = get_settings()
    data = _dataset(settings)
    train = get_split(data, "train", settings)
    validation = get_split(data, "validation", settings)
    test = get_split(data, "test", settings)
    train_end = pd.Timestamp(settings.train_end, tz="UTC")
    validation_end = pd.Timestamp(settings.val_end, tz="UTC")
    test_end = pd.Timestamp(settings.test_end, tz="UTC")

    assert (train["label_window_end"] <= train_end).all()
    assert (validation["label_window_end"] <= validation_end).all()
    assert (test["label_window_end"] <= test_end).all()
