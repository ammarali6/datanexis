import math

import numpy as np
import pandas as pd

from app.core.config import IndicatorPeriods
from app.services.features.candles import add_candle_geometry
from app.services.features.indicators import add_indicators


def _ema_reference(values: list[float], span: int) -> list[float]:
    alpha = 2 / (span + 1)
    result = [values[0]]
    for value in values[1:]:
        result.append(alpha * value + (1 - alpha) * result[-1])
    return result


def _wilder_reference(values: list[float], period: int) -> list[float]:
    alpha = 1 / period
    result = [values[0]]
    for value in values[1:]:
        result.append(alpha * value + (1 - alpha) * result[-1])
    return result


def _rsi_reference(values: list[float], period: int) -> list[float]:
    changes = [math.nan, *(right - left for left, right in zip(values, values[1:]))]
    gains = [math.nan, *(max(change, 0) for change in changes[1:])]
    losses = [math.nan, *(max(-change, 0) for change in changes[1:])]
    average_gains: list[float] = [math.nan]
    average_losses: list[float] = [math.nan]

    for index in range(1, len(values)):
        if index == 1:
            average_gains.append(gains[index])
            average_losses.append(losses[index])
        else:
            average_gains.append(
                (average_gains[-1] * (period - 1) + gains[index]) / period
            )
            average_losses.append(
                (average_losses[-1] * (period - 1) + losses[index]) / period
            )

    result = [math.nan]
    for gain, loss in zip(average_gains[1:], average_losses[1:]):
        relative_strength = gain / loss if loss else math.inf
        result.append(100 - 100 / (1 + relative_strength))
    return result


def _true_range_reference(
    highs: list[float],
    lows: list[float],
    closes: list[float],
) -> list[float]:
    result = [highs[0] - lows[0]]
    for index in range(1, len(highs)):
        result.append(
            max(
                highs[index] - lows[index],
                abs(highs[index] - closes[index - 1]),
                abs(lows[index] - closes[index - 1]),
            )
        )
    return result


def test_indicators_match_independent_recursive_references() -> None:
    closes = [10.0, 11.0, 10.0, 12.0, 12.0, 13.0]
    highs = [11.0, 12.0, 11.5, 13.0, 13.0, 14.0]
    lows = [9.0, 10.0, 9.0, 11.0, 11.5, 12.0]
    periods = IndicatorPeriods(
        ema_fast=2,
        ema_slow=3,
        rsi=3,
        atr=3,
        bollinger_period=3,
        bollinger_std=2,
    )
    frame = pd.DataFrame(
        {
            "open": [value - 0.5 for value in closes],
            "high": highs,
            "low": lows,
            "close": closes,
        }
    )

    result = add_indicators(frame, periods)
    true_range = _true_range_reference(highs, lows, closes)
    atr = _wilder_reference(true_range, periods.atr)
    expected_middle: list[float] = [math.nan] * len(closes)
    expected_upper: list[float] = [math.nan] * len(closes)
    expected_lower: list[float] = [math.nan] * len(closes)
    expected_percent_b: list[float] = [math.nan] * len(closes)
    expected_bandwidth: list[float] = [math.nan] * len(closes)
    for index in range(periods.bollinger_period - 1, len(closes)):
        window = closes[index - periods.bollinger_period + 1 : index + 1]
        mean = sum(window) / periods.bollinger_period
        variance = sum((value - mean) ** 2 for value in window) / periods.bollinger_period
        deviation = math.sqrt(variance)
        expected_middle[index] = mean
        expected_upper[index] = mean + periods.bollinger_std * deviation
        expected_lower[index] = mean - periods.bollinger_std * deviation
        expected_percent_b[index] = (
            closes[index] - expected_lower[index]
        ) / (expected_upper[index] - expected_lower[index])
        expected_bandwidth[index] = (
            expected_upper[index] - expected_lower[index]
        ) / mean

    np.testing.assert_allclose(
        result[f"ema_{periods.ema_fast}"],
        _ema_reference(closes, periods.ema_fast),
        rtol=1e-12,
        atol=1e-12,
    )
    np.testing.assert_allclose(
        result[f"ema_{periods.ema_slow}"],
        _ema_reference(closes, periods.ema_slow),
        rtol=1e-12,
        atol=1e-12,
    )
    np.testing.assert_allclose(
        result[f"rsi_{periods.rsi}"],
        _rsi_reference(closes, periods.rsi),
        equal_nan=True,
        rtol=1e-12,
        atol=1e-12,
    )
    np.testing.assert_allclose(
        result["true_range"], true_range, rtol=1e-12, atol=1e-12
    )
    np.testing.assert_allclose(
        result[f"atr_{periods.atr}"], atr, rtol=1e-12, atol=1e-12
    )
    np.testing.assert_allclose(
        result["bollinger_middle"],
        expected_middle,
        equal_nan=True,
        rtol=1e-12,
        atol=1e-12,
    )
    np.testing.assert_allclose(
        result["bollinger_upper"],
        expected_upper,
        equal_nan=True,
        rtol=1e-12,
        atol=1e-12,
    )
    np.testing.assert_allclose(
        result["bollinger_lower"],
        expected_lower,
        equal_nan=True,
        rtol=1e-12,
        atol=1e-12,
    )
    np.testing.assert_allclose(
        result["bollinger_percent_b"],
        expected_percent_b,
        equal_nan=True,
        rtol=1e-12,
        atol=1e-12,
    )
    np.testing.assert_allclose(
        result["bollinger_bandwidth"],
        expected_bandwidth,
        equal_nan=True,
        rtol=1e-12,
        atol=1e-12,
    )


def test_bollinger_derived_features_and_candle_geometry() -> None:
    periods = IndicatorPeriods(
        ema_fast=2,
        ema_slow=3,
        rsi=3,
        atr=3,
        bollinger_period=2,
        bollinger_std=2,
    )
    frame = pd.DataFrame(
        {
            "open": [10.0, 10.0, 12.0],
            "high": [10.0, 12.0, 12.0],
            "low": [10.0, 10.0, 12.0],
            "close": [10.0, 11.0, 12.0],
        }
    )

    indicators = add_indicators(frame, periods)
    candles = add_candle_geometry(frame)

    assert indicators["bollinger_percent_b"].iloc[-1] == 0.75
    assert indicators["bollinger_bandwidth"].iloc[-1] > 0
    assert candles["body_ratio"].tolist() == [0.0, 0.5, 0.0]
    assert candles["direction"].tolist() == [0, 1, 0]
