import pandas as pd

from app.core.config import IndicatorPeriods


def add_indicators(
    df: pd.DataFrame,
    periods: IndicatorPeriods,
) -> pd.DataFrame:
    result = df.copy()
    close = result["close"]
    high = result["high"]
    low = result["low"]

    result[f"ema_{periods.ema_fast}"] = close.ewm(
        span=periods.ema_fast,
        adjust=False,
    ).mean()
    result[f"ema_{periods.ema_slow}"] = close.ewm(
        span=periods.ema_slow,
        adjust=False,
    ).mean()

    price_change = close.diff()
    average_gain = price_change.clip(lower=0).ewm(
        alpha=1 / periods.rsi,
        adjust=False,
    ).mean()
    average_loss = -price_change.clip(upper=0).ewm(
        alpha=1 / periods.rsi,
        adjust=False,
    ).mean()
    relative_strength = average_gain / average_loss
    result[f"rsi_{periods.rsi}"] = 100 - 100 / (1 + relative_strength)

    previous_close = close.shift(1)
    true_range = pd.concat(
        [
            high - low,
            (high - previous_close).abs(),
            (low - previous_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    result["true_range"] = true_range
    result[f"atr_{periods.atr}"] = true_range.ewm(
        alpha=1 / periods.atr,
        adjust=False,
    ).mean()

    middle = close.rolling(window=periods.bollinger_period).mean()
    deviation = close.rolling(window=periods.bollinger_period).std(ddof=0)
    upper = middle + periods.bollinger_std * deviation
    lower_band = middle - periods.bollinger_std * deviation
    result["bollinger_middle"] = middle
    result["bollinger_upper"] = upper
    result["bollinger_lower"] = lower_band
    result["bollinger_percent_b"] = (close - lower_band) / (upper - lower_band)
    result["bollinger_bandwidth"] = (upper - lower_band) / middle

    return result
