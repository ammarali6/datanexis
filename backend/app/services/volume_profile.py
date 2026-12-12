import numpy as np
import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.levels import (
    VolumeProfileBin,
    VolumeProfileLevel,
    VolumeProfilePayload,
)
from app.services.history import dataset_version, load_analysis_candles


DEFAULT_LOOKBACK_DAYS = 30
DEFAULT_BIN_COUNT = 48
DEFAULT_VALUE_AREA_FRACTION = 0.70
MAX_NODE_COUNT = 3


def _allocate_volume(candles: pd.DataFrame, edges: np.ndarray) -> np.ndarray:
    bin_count = len(edges) - 1
    allocated = np.zeros(bin_count, dtype="float64")
    for row in candles.itertuples(index=False):
        low = float(row.low)
        high = float(row.high)
        volume = float(row.volume)
        if high == low:
            index = int(np.searchsorted(edges, float(row.close), side="right") - 1)
            index = min(max(index, 0), bin_count - 1)
            allocated[index] += volume
            continue

        first = max(0, int(np.searchsorted(edges, low, side="right") - 1))
        last = min(
            bin_count - 1,
            int(np.searchsorted(edges, high, side="left") - 1),
        )
        width = high - low
        for index in range(first, last + 1):
            overlap = max(
                0.0,
                min(high, edges[index + 1]) - max(low, edges[index]),
            )
            allocated[index] += volume * overlap / width
    return allocated


def profile_reference_prices(
    candles: pd.DataFrame,
    *,
    bin_count: int = DEFAULT_BIN_COUNT,
    value_area_fraction: float = DEFAULT_VALUE_AREA_FRACTION,
) -> dict[str, float]:
    """Return the POC/VAH/VAL prices from one closed-candle profile window."""
    if candles.empty:
        raise ValueError("A volume profile requires at least one candle.")
    if not 12 <= bin_count <= 200:
        raise ValueError("bin_count must be between 12 and 200.")
    if not np.isfinite(value_area_fraction) or not 0.5 <= value_area_fraction <= 0.9:
        raise ValueError("value_area_fraction must be between 0.5 and 0.9.")

    prices = candles[["low", "high", "close"]].to_numpy(dtype="float64")
    volumes = candles["volume"].to_numpy(dtype="float64")
    if not np.isfinite(prices).all() or not np.isfinite(volumes).all():
        raise ValueError("Profile source contains non-finite price or volume data.")
    if (candles["high"] < candles["low"]).any() or (candles["volume"] < 0).any():
        raise ValueError("Profile source contains invalid OHLCV ranges.")

    source_volume = float(candles["volume"].sum())
    if source_volume <= 0:
        raise ValueError("A volume profile requires positive source volume.")
    price_low = float(candles["low"].min())
    price_high = float(candles["high"].max())
    if price_high <= price_low:
        padding = max(abs(price_low) * 1e-9, 1e-9)
        price_low -= padding
        price_high += padding
    edges = np.linspace(price_low, price_high, bin_count + 1, dtype="float64")
    allocated = _allocate_volume(candles, edges)
    poc_index = int(np.argmax(allocated))

    target_volume = source_volume * value_area_fraction
    left_index = right_index = poc_index
    included_volume = float(allocated[poc_index])
    while included_volume < target_volume and (
        left_index > 0 or right_index < bin_count - 1
    ):
        left_volume = allocated[left_index - 1] if left_index > 0 else -np.inf
        right_volume = (
            allocated[right_index + 1]
            if right_index < bin_count - 1
            else -np.inf
        )
        if left_volume >= right_volume:
            left_index -= 1
            included_volume += float(allocated[left_index])
        else:
            right_index += 1
            included_volume += float(allocated[right_index])

    return {
        "POC": float((edges[poc_index] + edges[poc_index + 1]) / 2),
        "VAH": float(edges[right_index + 1]),
        "VAL": float(edges[left_index]),
    }


def _profile_level(
    label: str,
    index: int,
    allocated: np.ndarray,
    edges: np.ndarray,
    total_volume: float,
) -> VolumeProfileLevel:
    volume = float(allocated[index])
    if label == "VAH":
        price = float(edges[index + 1])
    elif label == "VAL":
        price = float(edges[index])
    else:
        price = float((edges[index] + edges[index + 1]) / 2)
    return VolumeProfileLevel(
        label=label,
        price=price,
        bin_low=float(edges[index]),
        bin_high=float(edges[index + 1]),
        allocated_volume=volume,
        volume_share=volume / total_volume,
    )


def _volume_nodes(
    allocated: np.ndarray,
    edges: np.ndarray,
    total_volume: float,
    kind: str,
) -> list[VolumeProfileLevel]:
    candidates: list[int] = []
    for index, value in enumerate(allocated):
        left = allocated[index - 1] if index > 0 else (
            -np.inf if kind == "high" else np.inf
        )
        right = allocated[index + 1] if index + 1 < len(allocated) else (
            -np.inf if kind == "high" else np.inf
        )
        if kind == "high" and value > 0 and value > left and value >= right:
            candidates.append(index)
        elif kind == "low" and value < left and value <= right:
            candidates.append(index)

    if kind == "high":
        candidates.sort(key=lambda index: (-allocated[index], index))
    else:
        candidates.sort(key=lambda index: (allocated[index], index))
    prefix = "HVN" if kind == "high" else "LVN"
    return [
        _profile_level(f"{prefix} {number}", index, allocated, edges, total_volume)
        for number, index in enumerate(candidates[:MAX_NODE_COUNT], start=1)
    ]


def build_volume_profile(
    symbol: str,
    timeframe: str,
    as_of: str | pd.Timestamp | None = None,
    *,
    lookback_days: int = DEFAULT_LOOKBACK_DAYS,
    bin_count: int = DEFAULT_BIN_COUNT,
    value_area_fraction: float = DEFAULT_VALUE_AREA_FRACTION,
    settings: Settings | None = None,
) -> VolumeProfilePayload:
    settings = settings or get_settings()
    if timeframe not in {"4h", "1d"}:
        raise ValueError("Volume profiles support only 4h and 1d candles.")
    if not 7 <= lookback_days <= 365:
        raise ValueError("lookback_days must be between 7 and 365.")
    if not 12 <= bin_count <= 200:
        raise ValueError("bin_count must be between 12 and 200.")
    if not np.isfinite(value_area_fraction) or not 0.5 <= value_area_fraction <= 0.9:
        raise ValueError("value_area_fraction must be between 0.5 and 0.9.")

    candles, effective_as_of, _ = load_analysis_candles(
        symbol,
        timeframe,
        as_of,
        settings,
    )
    requested_range_start = effective_as_of - pd.Timedelta(days=lookback_days)
    timestamps = pd.to_datetime(candles["timestamp"], utc=True)
    profile = candles.loc[timestamps.ge(requested_range_start)].copy()
    if profile.empty:
        raise FileNotFoundError(
            f"No {timeframe} candles are available in the requested profile range."
        )
    profile = profile.sort_values("timestamp").reset_index(drop=True)

    duration = (
        pd.Timedelta(hours=4)
        if timeframe == "4h"
        else pd.Timedelta(days=1)
    )
    first_expected = requested_range_start.ceil(duration)
    last_expected = effective_as_of - duration
    if last_expected >= first_expected:
        expected_candles = pd.date_range(
            first_expected,
            last_expected,
            freq=duration,
        )
    else:
        expected_candles = pd.DatetimeIndex([], tz="UTC")
    actual_candles = pd.DatetimeIndex(pd.to_datetime(profile["timestamp"], utc=True))
    expected_candle_count = len(expected_candles)
    missing_candle_count = len(expected_candles.difference(actual_candles))

    prices = profile[["low", "high", "close"]].to_numpy(dtype="float64")
    volumes = profile["volume"].to_numpy(dtype="float64")
    if not np.isfinite(prices).all() or not np.isfinite(volumes).all():
        raise ValueError("Profile source contains non-finite price or volume data.")
    if (profile["high"] < profile["low"]).any() or (profile["volume"] < 0).any():
        raise ValueError("Profile source contains invalid OHLCV ranges.")

    source_volume = float(profile["volume"].sum())
    if source_volume <= 0:
        raise ValueError("A volume profile requires positive source volume.")
    price_low = float(profile["low"].min())
    price_high = float(profile["high"].max())
    if price_high <= price_low:
        padding = max(abs(price_low) * 1e-9, 1e-9)
        price_low -= padding
        price_high += padding
    edges = np.linspace(price_low, price_high, bin_count + 1, dtype="float64")
    allocated = _allocate_volume(profile, edges)
    allocated_volume = float(allocated.sum())
    poc_index = int(np.argmax(allocated))

    value_area_target = source_volume * value_area_fraction
    left_index = right_index = poc_index
    included_volume = float(allocated[poc_index])
    while included_volume < value_area_target and (
        left_index > 0 or right_index < bin_count - 1
    ):
        left_volume = allocated[left_index - 1] if left_index > 0 else -np.inf
        right_volume = (
            allocated[right_index + 1]
            if right_index < bin_count - 1
            else -np.inf
        )
        if left_volume >= right_volume:
            left_index -= 1
            included_volume += float(allocated[left_index])
        else:
            right_index += 1
            included_volume += float(allocated[right_index])

    bins = [
        VolumeProfileBin(
            index=index,
            price_low=float(edges[index]),
            price_high=float(edges[index + 1]),
            allocated_volume=float(allocated[index]),
            volume_share=float(allocated[index] / source_volume),
        )
        for index in range(bin_count)
    ]
    source_start = pd.Timestamp(profile.iloc[0]["timestamp"])
    source_end = effective_as_of
    range_label = (
        f"{symbol} {timeframe} candles from {source_start.isoformat()} through "
        f"{source_end.isoformat()} UTC; {lookback_days}-day requested range"
    )
    return VolumeProfilePayload(
        symbol=symbol,
        timeframe=timeframe,
        as_of=effective_as_of.to_pydatetime(),
        dataset_version=dataset_version(settings),
        requested_range_start=requested_range_start.to_pydatetime(),
        source_range_start=source_start.to_pydatetime(),
        source_range_end=source_end.to_pydatetime(),
        source_range_label=range_label,
        source_candle_count=len(profile),
        expected_candle_count=expected_candle_count,
        missing_candle_count=missing_candle_count,
        source_complete=(
            missing_candle_count == 0 and actual_candles.equals(expected_candles)
        ),
        source_volume=source_volume,
        allocated_volume=allocated_volume,
        volume_conservation_error=allocated_volume - source_volume,
        value_area_fraction=value_area_fraction,
        bin_count=bin_count,
        price_low=price_low,
        price_high=price_high,
        poc=_profile_level("POC", poc_index, allocated, edges, source_volume),
        vah=_profile_level("VAH", right_index, allocated, edges, source_volume),
        val=_profile_level("VAL", left_index, allocated, edges, source_volume),
        high_volume_nodes=_volume_nodes(allocated, edges, source_volume, "high"),
        low_volume_nodes=_volume_nodes(allocated, edges, source_volume, "low"),
        bins=bins,
    )
