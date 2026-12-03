import numpy as np
import pandas as pd

from app.core.config import get_settings
from app.services.features.pipeline import compute_features
from ml.features import ML_FEATURE_COLUMNS, build_ml_features


def _synthetic_market_data(timeframe: str, rows: int = 600) -> pd.DataFrame:
    rng = np.random.default_rng(42)
    close = 100 * np.exp(np.cumsum(rng.normal(0, 0.003, size=rows)))
    open_price = np.r_[close[0], close[:-1]]
    high = np.maximum(open_price, close) * (1 + rng.uniform(0, 0.01, rows))
    low = np.minimum(open_price, close) * (1 - rng.uniform(0, 0.01, rows))
    return pd.DataFrame(
        {
            "timestamp": pd.date_range(
                "2024-01-01",
                periods=rows,
                freq="h",
                tz="UTC",
            ),
            "open": open_price,
            "high": high,
            "low": low,
            "close": close,
            "volume": rng.uniform(1, 100, rows),
            "symbol": "BTC/USDT",
            "timeframe": timeframe,
            "source": "synthetic",
        }
    )


def test_feature_values_at_timestamp_do_not_depend_on_future_candles() -> None:
    settings = get_settings()
    timeframe = "1h"
    cleaned = _synthetic_market_data(timeframe)

    full_features = compute_features(cleaned, timeframe, settings)
    full_ml_features = build_ml_features(full_features, settings)
    selected_rows = np.random.default_rng(settings.random_seed).choice(
        len(cleaned),
        size=20,
        replace=False,
    )

    for row_index in selected_rows:
        truncated_features = compute_features(
            cleaned.iloc[: row_index + 1],
            timeframe,
            settings,
        )
        truncated_ml_features = build_ml_features(
            truncated_features,
            settings,
        )
        full_row = full_features.iloc[row_index]
        truncated_row = truncated_features.iloc[-1]

        for column in full_features.columns:
            full_value = full_row[column]
            truncated_value = truncated_row[column]
            if pd.isna(full_value) and pd.isna(truncated_value):
                continue
            if isinstance(full_value, (int, float, np.number)) and isinstance(
                truncated_value, (int, float, np.number)
            ):
                assert np.isclose(
                    full_value,
                    truncated_value,
                    rtol=1e-9,
                    atol=1e-9,
                    equal_nan=True,
                ), f"{column} differs at row {row_index}"
            else:
                assert full_value == truncated_value, (
                    f"{column} differs at row {row_index}: "
                    f"{full_value!r} != {truncated_value!r}"
                )

        full_ml_row = full_ml_features.iloc[row_index]
        truncated_ml_row = truncated_ml_features.iloc[-1]
        for column in ML_FEATURE_COLUMNS:
            full_value = full_ml_row[column]
            truncated_value = truncated_ml_row[column]
            if pd.isna(full_value) and pd.isna(truncated_value):
                continue
            assert np.isclose(
                full_value,
                truncated_value,
                rtol=1e-9,
                atol=1e-9,
                equal_nan=True,
            ), f"ML feature {column} differs at row {row_index}"
