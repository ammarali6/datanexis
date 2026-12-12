from __future__ import annotations

import numpy as np
import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.levels import ProfileReactionScore, ProfileReactionsPayload
from app.services.history import dataset_version, load_analysis_candles
from app.services.volume_profile import (
    DEFAULT_BIN_COUNT,
    DEFAULT_LOOKBACK_DAYS,
    DEFAULT_VALUE_AREA_FRACTION,
    profile_reference_prices,
)


SNAPSHOT_INTERVAL_DAYS = 2
TOUCH_WINDOW_HOURS = 24
RESOLUTION_HOURS = 24
MIN_RESOLVED_SAMPLES = 30
REACTION_ATR_PERIOD = 14
POSITIVE_MOVE_ATR = 0.5
CLOSE_THROUGH_ATR = 0.25


def _atr_before_each_bar(frame: pd.DataFrame, period: int) -> np.ndarray:
    timestamps = pd.to_datetime(frame["timestamp"], utc=True)
    segments = timestamps.diff().ne(pd.Timedelta(hours=1)).cumsum()
    result = np.full(len(frame), np.nan, dtype="float64")
    for _, indexes in segments.groupby(segments).groups.items():
        positions = np.asarray(list(indexes), dtype="int64")
        candles = frame.iloc[positions]
        high = pd.to_numeric(candles["high"], errors="coerce")
        low = pd.to_numeric(candles["low"], errors="coerce")
        close = pd.to_numeric(candles["close"], errors="coerce")
        previous_close = close.shift(1)
        true_range = pd.concat(
            [
                high - low,
                (high - previous_close).abs(),
                (low - previous_close).abs(),
            ],
            axis=1,
        ).max(axis=1)
        atr = true_range.ewm(
            alpha=1 / period,
            adjust=False,
            min_periods=period,
        ).mean()
        result[positions] = atr.shift(1).to_numpy(dtype="float64")
    return result


def _first_touch_side(
    hourly: pd.DataFrame,
    start_index: int,
    level: float,
    previous_close: float,
) -> tuple[int, int] | None:
    for offset in range(TOUCH_WINDOW_HOURS):
        index = start_index + offset
        candle = hourly.iloc[index]
        if previous_close > level and float(candle.low) <= level <= float(candle.high):
            return index, 1
        if previous_close < level and float(candle.low) <= level <= float(candle.high):
            return index, -1
        previous_close = float(candle.close)
    return None


def _reaction_outcome(
    hourly: pd.DataFrame,
    touch_index: int,
    side: int,
    level: float,
    atr_at_touch: float,
) -> str:
    target = level + side * POSITIVE_MOVE_ATR * atr_at_touch
    close_through = level - side * CLOSE_THROUGH_ATR * atr_at_touch
    first_outcome = touch_index + 1
    last_outcome = first_outcome + RESOLUTION_HOURS
    for candle in hourly.iloc[first_outcome:last_outcome].itertuples(index=False):
        reached_target = (
            float(candle.high) >= target
            if side > 0
            else float(candle.low) <= target
        )
        closed_through = (
            float(candle.close) <= close_through
            if side > 0
            else float(candle.close) >= close_through
        )
        if reached_target and closed_through:
            return "unresolved"
        if reached_target:
            return "positive"
        if closed_through:
            return "negative"
    return "unresolved"


def _wilson_interval(
    successes: int,
    sample_count: int,
    z: float,
) -> tuple[float, float]:
    rate = successes / sample_count
    z_squared = z**2
    denominator = 1 + z_squared / sample_count
    center = (rate + z_squared / (2 * sample_count)) / denominator
    margin = (
        z
        * np.sqrt(
            rate * (1 - rate) / sample_count
            + z_squared / (4 * sample_count**2)
        )
        / denominator
    )
    return max(0.0, float(center - margin)), min(1.0, float(center + margin))


def build_profile_reactions(
    symbol: str,
    timeframe: str,
    as_of: str | pd.Timestamp | None = None,
    *,
    lookback_days: int = DEFAULT_LOOKBACK_DAYS,
    bin_count: int = DEFAULT_BIN_COUNT,
    value_area_fraction: float = DEFAULT_VALUE_AREA_FRACTION,
    settings: Settings | None = None,
) -> ProfileReactionsPayload:
    """Summarize causal reactions to rolling, previously-known volume-profile levels."""
    settings = settings or get_settings()
    if timeframe not in {"4h", "1d"}:
        raise ValueError("Profile reactions support only 4h and 1d profiles.")
    if not 7 <= lookback_days <= 365:
        raise ValueError("lookback_days must be between 7 and 365.")
    if not 12 <= bin_count <= 200:
        raise ValueError("bin_count must be between 12 and 200.")
    if not np.isfinite(value_area_fraction) or not 0.5 <= value_area_fraction <= 0.9:
        raise ValueError("value_area_fraction must be between 0.5 and 0.9.")

    profile_candles, profile_as_of, _ = load_analysis_candles(
        symbol,
        timeframe,
        as_of,
        settings,
    )
    hourly_candles, hourly_as_of, _ = load_analysis_candles(
        symbol,
        "1h",
        as_of,
        settings,
    )
    effective_as_of = min(profile_as_of, hourly_as_of)
    profile_candles = profile_candles.copy().sort_values("timestamp").reset_index(drop=True)
    hourly_candles = hourly_candles.copy().sort_values("timestamp").reset_index(drop=True)
    profile_timestamps = pd.DatetimeIndex(
        pd.to_datetime(profile_candles["timestamp"], utc=True)
    )
    hourly_timestamps = pd.DatetimeIndex(
        pd.to_datetime(hourly_candles["timestamp"], utc=True)
    )
    duration = pd.Timedelta(hours=4) if timeframe == "4h" else pd.Timedelta(days=1)
    lookback = pd.Timedelta(days=lookback_days)
    outcome_window = pd.Timedelta(hours=TOUCH_WINDOW_HOURS + RESOLUTION_HOURS)
    earliest_snapshot = (profile_timestamps[0] + lookback).ceil("D")
    latest_snapshot = (effective_as_of - outcome_window).floor("D")
    snapshots = (
        pd.date_range(earliest_snapshot, latest_snapshot, freq=f"{SNAPSHOT_INTERVAL_DAYS}D")
        if latest_snapshot >= earliest_snapshot
        else pd.DatetimeIndex([], tz="UTC")
    )

    atr_values = _atr_before_each_bar(hourly_candles, REACTION_ATR_PERIOD)
    hour_position = {timestamp: index for index, timestamp in enumerate(hourly_timestamps)}
    expected_hourly = pd.Timedelta(hours=1)
    counters = {
        label: {
            "eligible": 0,
            "no_touch": 0,
            "touch": 0,
            "positive": 0,
            "negative": 0,
            "unresolved": 0,
        }
        for label in ("POC", "VAH", "VAL")
    }
    excluded_profile = 0
    excluded_outcome = 0
    eligible_snapshots = 0

    for snapshot in snapshots:
        requested_start = snapshot - lookback
        first_expected = requested_start.ceil(duration)
        last_expected = snapshot - duration
        expected_profile = (
            pd.date_range(first_expected, last_expected, freq=duration)
            if last_expected >= first_expected
            else pd.DatetimeIndex([], tz="UTC")
        )
        profile_mask = (profile_timestamps >= first_expected) & (
            profile_timestamps <= last_expected
        )
        profile_window = profile_candles.loc[profile_mask].copy().reset_index(drop=True)
        actual_profile = pd.DatetimeIndex(
            pd.to_datetime(profile_window["timestamp"], utc=True)
        )
        if not len(expected_profile) or not actual_profile.equals(expected_profile):
            excluded_profile += 1
            continue

        start_index = hour_position.get(snapshot)
        previous_index = hour_position.get(snapshot - expected_hourly)
        expected_window = pd.date_range(
            snapshot,
            snapshot + outcome_window,
            freq=expected_hourly,
            inclusive="left",
        )
        if start_index is None or previous_index != start_index - 1:
            excluded_outcome += 1
            continue
        actual_window = hourly_timestamps[start_index : start_index + len(expected_window)]
        if len(actual_window) != len(expected_window) or not actual_window.equals(
            expected_window
        ):
            excluded_outcome += 1
            continue

        try:
            prices = profile_reference_prices(
                profile_window,
                bin_count=bin_count,
                value_area_fraction=value_area_fraction,
            )
        except ValueError:
            excluded_profile += 1
            continue

        eligible_snapshots += 1
        outcome_frame = hourly_candles.iloc[
            start_index : start_index + len(expected_window)
        ].reset_index(drop=True)
        for label, level in prices.items():
            score = counters[label]
            score["eligible"] += 1
            touch = _first_touch_side(
                outcome_frame,
                0,
                level,
                float(hourly_candles.iloc[previous_index]["close"]),
            )
            if touch is None:
                score["no_touch"] += 1
                continue
            touch_index, side = touch
            score["touch"] += 1
            atr_at_touch = atr_values[start_index + touch_index]
            if not np.isfinite(atr_at_touch) or atr_at_touch <= 0:
                score["unresolved"] += 1
                continue
            outcome = _reaction_outcome(
                outcome_frame,
                touch_index,
                side,
                level,
                float(atr_at_touch),
            )
            score[outcome] += 1

    score_payloads: list[ProfileReactionScore] = []
    for label, score in counters.items():
        sample_count = score["positive"] + score["negative"]
        status = "ok" if sample_count >= MIN_RESOLVED_SAMPLES else "insufficient_evidence"
        if status == "ok":
            positive_rate = score["positive"] / sample_count
            ci_low, ci_high = _wilson_interval(
                score["positive"],
                sample_count,
                settings.wilson_z,
            )
        else:
            positive_rate = ci_low = ci_high = None
        score_payloads.append(
            ProfileReactionScore(
                label=label,
                eligible_snapshot_count=score["eligible"],
                no_touch_count=score["no_touch"],
                touch_count=score["touch"],
                sample_count=sample_count,
                positive_count=score["positive"],
                negative_count=score["negative"],
                unresolved_count=score["unresolved"],
                positive_rate=positive_rate,
                ci_low=ci_low,
                ci_high=ci_high,
                status=status,
            )
        )

    first_snapshot = snapshots[0].to_pydatetime() if len(snapshots) else None
    last_snapshot = snapshots[-1].to_pydatetime() if len(snapshots) else None
    status = (
        "ok"
        if any(item.status == "ok" for item in score_payloads)
        else "insufficient_evidence"
    )
    return ProfileReactionsPayload(
        symbol=symbol,
        timeframe=timeframe,
        as_of=effective_as_of.to_pydatetime(),
        dataset_version=dataset_version(settings),
        lookback_days=lookback_days,
        snapshot_interval_days=SNAPSHOT_INTERVAL_DAYS,
        first_snapshot_at=first_snapshot,
        last_snapshot_at=last_snapshot,
        candidate_snapshot_count=len(snapshots),
        eligible_snapshot_count=eligible_snapshots,
        excluded_incomplete_profile_count=excluded_profile,
        excluded_incomplete_outcome_count=excluded_outcome,
        scores=score_payloads,
        status=status,
    )
