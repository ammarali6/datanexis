import numpy as np
import pandas as pd

from app.core.config import get_settings
from ml.dataset import build_ml_dataset
from ml.features import ML_FEATURE_COLUMNS, build_ml_features


def _feature_source(settings, row_count):
    timestamps = pd.date_range(
        settings.backfill_start,
        periods=row_count,
        freq="h",
        tz="UTC",
    )
    close = np.arange(row_count, dtype="float64") + 100.0
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "symbol": "BTC/USDT",
            "timeframe": settings.primary_timeframe,
            "source": "synthetic",
            "open": close - 0.5,
            "high": close + 1.0,
            "low": close - 1.0,
            "close": close,
            "volume": np.full(row_count, 100.0),
            "ema_20": close - 0.2,
            "ema_50": close - 0.4,
            "atr_14": np.full(row_count, 2.0),
            "rsi_14": np.full(row_count, 50.0),
            "bollinger_percent_b": np.full(row_count, 0.5),
            "bollinger_bandwidth": np.full(row_count, 0.1),
            "range": np.full(row_count, 2.0),
            "body": np.full(row_count, 0.5),
            "body_ratio": np.full(row_count, 0.25),
            "upper_wick": np.full(row_count, 0.5),
            "lower_wick": np.full(row_count, 1.0),
            "direction": np.ones(row_count),
            "trend_state": ["range"] * row_count,
            "last_high_structure": pd.Series(
                [pd.NA] * row_count,
                dtype="string",
            ),
            "last_low_structure": pd.Series(
                [pd.NA] * row_count,
                dtype="string",
            ),
            "bullish_bos": np.zeros(row_count, dtype=bool),
            "bearish_bos": np.zeros(row_count, dtype=bool),
            "close_to_previous_week_high_atr": np.zeros(row_count),
            "close_to_previous_week_low_atr": np.zeros(row_count),
            "close_to_previous_week_close_atr": np.zeros(row_count),
            "nearest_support_upper": np.full(row_count, np.nan),
            "nearest_resistance_lower": np.full(row_count, np.nan),
            "support_zone_count": np.zeros(row_count),
            "resistance_zone_count": np.zeros(row_count),
            "contested_zone_count": np.zeros(row_count),
            "bullish_fvg_status": pd.Series(
                [pd.NA] * row_count,
                dtype="string",
            ),
            "bearish_fvg_status": pd.Series(
                [pd.NA] * row_count,
                dtype="string",
            ),
            "equal_highs": np.zeros(row_count, dtype=bool),
            "equal_lows": np.zeros(row_count, dtype=bool),
            "is_warmup": [
                index < settings.warmup_candles
                for index in range(row_count)
            ],
            "gap_in_lookback": np.zeros(row_count, dtype=bool),
        }
    )


def test_ml_features_are_scale_free_numeric_and_finite_after_warmup():
    settings = get_settings()
    data = _feature_source(
        settings,
        settings.warmup_candles + settings.label_horizon_candles + 10,
    )

    features = build_ml_features(data, settings)

    assert tuple(features.columns) == ML_FEATURE_COLUMNS
    assert not {"open", "high", "low", "close", "volume"}.intersection(
        ML_FEATURE_COLUMNS
    )
    assert not any(
        column.endswith(("_first_pivot_time", "_last_touch_time"))
        for column in ML_FEATURE_COLUMNS
    )
    assert all(pd.api.types.is_numeric_dtype(dtype) for dtype in features.dtypes)
    assert np.isfinite(features.to_numpy(dtype="float64")).all()
    post_warmup = ~data["is_warmup"]
    assert np.isfinite(features.loc[post_warmup].to_numpy(dtype="float64")).all()
    assert (
        features.loc[post_warmup, "nearest_support_distance_atr"]
        == settings.zone_distance_cap_atr
    ).all()
    assert (
        features.loc[post_warmup, "nearest_resistance_distance_atr"]
        == settings.zone_distance_cap_atr
    ).all()


def test_dataset_keeps_rows_with_no_support_resistance_or_contested_zones(
    monkeypatch,
):
    settings = get_settings()
    row_count = (
        settings.warmup_candles
        + settings.label_horizon_candles
        + 10
    )
    data = _feature_source(settings, row_count)
    monkeypatch.setattr(
        "ml.dataset.load_feature_data",
        lambda symbol, timeframe, active_settings: data.copy(),
    )

    dataset = build_ml_dataset("BTC/USDT", settings=settings)

    expected_rows = row_count - settings.warmup_candles - settings.label_horizon_candles
    assert len(dataset) == expected_rows
    assert dataset["nearest_support_distance_atr"].eq(
        settings.zone_distance_cap_atr
    ).all()
    assert dataset["nearest_resistance_distance_atr"].eq(
        settings.zone_distance_cap_atr
    ).all()
    assert dataset["has_support_zone"].eq(0).all()
    assert dataset["has_resistance_zone"].eq(0).all()
    assert dataset["in_contested_zone"].eq(0).all()
