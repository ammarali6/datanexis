from datetime import datetime
from typing import Any, Literal

import numpy as np
import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.bias import (
    BiasCheckComparison,
    BiasCheckPayload,
    BootstrapInterval,
    DailyBiasBaseline,
    DailyBiasPayload,
)
from app.schemas.statistics import RateStatistic
from app.services.history import dataset_version, load_analysis_candles
from app.services.statistics import _daily_candles


DAILY_LABEL_DEFINITION = (
    "Bullish when the complete UTC daily close is above its open; bearish "
    "otherwise, including an exactly flat close. The label horizon is one day."
)
DAILY_FEATURE_DEFINITION = (
    "Features use only complete daily candles closed before the labelled UTC "
    "day: prior 1/3/7-day returns, prior 14-day ATR percentage, prior-day "
    "range percentage and direction, plus known UTC weekday and month."
)
BIAS_CHECK_DEFINITION = (
    "Historical comparison uses prior, fully observed 1h ideas in the same "
    "UTC session, with the requested direction and target/invalidation ATR "
    "multipliers. Ambiguous, unresolved and data-gap paths are counted "
    "separately; no intrabar order is inferred."
)
MIN_STATISTICAL_SAMPLE = 30
ATR_PERIOD = 14
HOUR_NANOSECONDS = int(pd.Timedelta(hours=1).value)
MIN_VALIDATION_DAYS = 60
BASELINE_BOOTSTRAP_BLOCK_LENGTH = 7


def _rate(events: int, n: int, z: float) -> RateStatistic:
    if n < MIN_STATISTICAL_SAMPLE:
        return RateStatistic(
            n=n,
            events=events,
            rate=None,
            ci_low=None,
            ci_high=None,
            status="insufficient_evidence",
        )
    rate = events / n
    z2 = z**2
    denominator = 1 + z2 / n
    center = (rate + z2 / (2 * n)) / denominator
    margin = z * np.sqrt(rate * (1 - rate) / n + z2 / (4 * n**2)) / denominator
    return RateStatistic(
        n=n,
        events=events,
        rate=float(rate),
        ci_low=max(0.0, float(center - margin)),
        ci_high=min(1.0, float(center + margin)),
        status="ok",
    )


def _moving_block_indices(n: int, seed: int, replicates: int = 1000) -> np.ndarray:
    block_length = min(BASELINE_BOOTSTRAP_BLOCK_LENGTH, n)
    generator = np.random.default_rng(seed)
    blocks = int(np.ceil(n / block_length))
    starts = generator.integers(0, n - block_length + 1, size=(replicates, blocks))
    offsets = np.arange(block_length)
    return (starts[:, :, None] + offsets[None, None, :]).reshape(replicates, -1)[:, :n]


def _bootstrap_rate(events: int, n: int, seed: int) -> BootstrapInterval:
    if n < MIN_STATISTICAL_SAMPLE:
        return BootstrapInterval(low=None, high=None)
    generator = np.random.default_rng(seed)
    rates = generator.binomial(n, events / n, size=1000) / n
    low, high = np.percentile(rates, [2.5, 97.5])
    return BootstrapInterval(low=float(low), high=float(high))


def build_daily_bias_rows(candles: pd.DataFrame, cutoff: pd.Timestamp) -> pd.DataFrame:
    """Build day-open features and next-close labels without using same-day OHLC."""
    daily, _, _, _ = _daily_candles(candles, cutoff)
    if daily.empty:
        return pd.DataFrame()

    rows = daily.copy()
    grouped = rows.groupby("segment", sort=False)
    previous_close = grouped["close"].shift(1)
    previous_previous_close = grouped["close"].shift(2)
    rows["prior_return_1d"] = previous_close.div(previous_previous_close).sub(1)
    rows["prior_return_3d"] = previous_close.div(grouped["close"].shift(4)).sub(1)
    rows["prior_return_7d"] = previous_close.div(grouped["close"].shift(8)).sub(1)
    rows["prior_volatility_14d_pct"] = rows["volatility_pct"]
    rows["prior_day_range_pct"] = (
        (grouped["high"].shift(1) - grouped["low"].shift(1))
        / rows["previous_close"]
        * 100
    )
    rows["prior_day_direction"] = grouped["bullish_close"].shift(1).astype("float64")
    rows["target_bullish"] = rows["bullish_close"].astype("int8")
    required = [
        "prior_return_1d",
        "prior_return_3d",
        "prior_return_7d",
        "prior_volatility_14d_pct",
        "prior_day_range_pct",
        "prior_day_direction",
    ]
    return rows.dropna(subset=required).reset_index(drop=True)


def _validation_baseline(
    name: Literal["training_base_rate", "previous_day_persistence"],
    train: pd.DataFrame,
    evaluation: pd.DataFrame,
    z: float,
    seed: int,
) -> DailyBiasBaseline:
    if evaluation.empty or train.empty:
        return DailyBiasBaseline(
            name=name,
            training_bullish_rate=(
                float(train["target_bullish"].mean()) if not train.empty and name == "training_base_rate" else None
            ),
            validation_accuracy=_rate(0, 0, z),
            validation_accuracy_bootstrap_95=BootstrapInterval(low=None, high=None),
        )
    if name == "training_base_rate":
        labels = evaluation["target_bullish"].to_numpy(dtype="int8")
        training_bullish_rate = float(train["target_bullish"].mean())
        majority = int(training_bullish_rate >= 0.5)
        predictions = np.full(len(labels), majority, dtype="int8")
        correct = int(np.count_nonzero(labels == majority))
    else:
        training_bullish_rate = None
        selected = evaluation.loc[evaluation["prior_day_direction"].notna()]
        labels = selected["target_bullish"].to_numpy(dtype="int8")
        predictions = selected["prior_day_direction"].to_numpy(dtype="int8")
        correct = int(np.count_nonzero(labels == predictions))
    if len(labels) < MIN_STATISTICAL_SAMPLE:
        bootstrap = BootstrapInterval(low=None, high=None)
    else:
        samples = _moving_block_indices(len(labels), seed)
        accuracy = np.mean(labels[samples] == predictions[samples], axis=1)
        low, high = np.percentile(accuracy, [2.5, 97.5])
        bootstrap = BootstrapInterval(low=float(low), high=float(high))
    return DailyBiasBaseline(
        name=name,
        training_bullish_rate=training_bullish_rate,
        validation_accuracy=_rate(correct, len(labels), z),
        validation_accuracy_bootstrap_95=bootstrap,
    )


def build_daily_bias(
    symbol: str,
    as_of: datetime | str | pd.Timestamp | None = None,
    *,
    settings: Settings | None = None,
) -> DailyBiasPayload:
    settings = settings or get_settings()
    if symbol not in settings.symbols:
        raise ValueError(f"Unknown symbol: {symbol}")
    candles, response_as_of, cutoff = load_analysis_candles(
        symbol, "1h", as_of, settings
    )
    rows = build_daily_bias_rows(candles, cutoff)
    train_end = pd.Timestamp(settings.train_end, tz="UTC")
    val_end = pd.Timestamp(settings.val_end, tz="UTC") + pd.Timedelta(days=1)
    train = rows.loc[rows["day"].le(train_end)]
    validation = rows.loc[rows["day"].gt(train_end) & rows["day"].lt(val_end)]
    validation_days = sorted(validation["day"].drop_duplicates().tolist())
    if len(validation_days) >= MIN_VALIDATION_DAYS:
        evaluation_start = validation_days[len(validation_days) // 2]
        calibration = validation.loc[validation["day"].lt(evaluation_start)]
        evaluation = validation.loc[validation["day"].ge(evaluation_start)]
    else:
        calibration = validation.iloc[0:0]
        evaluation = validation.iloc[0:0]
    status = (
        "model_pending"
        if len(train) and len(validation_days) >= MIN_VALIDATION_DAYS
        else "insufficient_history"
    )
    return DailyBiasPayload(
        symbol=symbol,
        as_of=response_as_of.to_pydatetime(),
        dataset_version=dataset_version(settings),
        status=status,
        train_start=(train["day"].min().date() if not train.empty else None),
        train_end=(train["day"].max().date() if not train.empty else None),
        validation_start=(validation["day"].min().date() if not validation.empty else None),
        validation_end=(validation["day"].max().date() if not validation.empty else None),
        train_sample_count=len(train),
        validation_sample_count=len(validation),
        calibration_start=(calibration["day"].min().date() if not calibration.empty else None),
        calibration_end=(calibration["day"].max().date() if not calibration.empty else None),
        calibration_sample_count=len(calibration),
        evaluation_start=(evaluation["day"].min().date() if not evaluation.empty else None),
        evaluation_end=(evaluation["day"].max().date() if not evaluation.empty else None),
        evaluation_sample_count=len(evaluation),
        baselines=[
            _validation_baseline(
                "training_base_rate",
                train,
                evaluation,
                settings.wilson_z,
                settings.random_seed,
            ),
            _validation_baseline(
                "previous_day_persistence",
                train,
                evaluation,
                settings.wilson_z,
                settings.random_seed + 1,
            ),
        ],
        model_status="not_trained",
        label_definition=DAILY_LABEL_DEFINITION,
        feature_definition=DAILY_FEATURE_DEFINITION,
    )


def _utc_timestamp(value: datetime | str | pd.Timestamp) -> pd.Timestamp:
    timestamp = pd.Timestamp(value)
    return timestamp.tz_localize("UTC") if timestamp.tzinfo is None else timestamp.tz_convert("UTC")


def _session(hour: int) -> str:
    if hour < 8:
        return "asia"
    if hour < 13:
        return "london"
    if hour < 21:
        return "new_york"
    return "remainder"


def _atr_series(frame: pd.DataFrame) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    timestamps = pd.DatetimeIndex(frame["timestamp"]).as_unit("ns").asi8
    high = frame["high"].to_numpy(dtype="float64")
    low = frame["low"].to_numpy(dtype="float64")
    close = frame["close"].to_numpy(dtype="float64")
    n = len(frame)
    contiguous = np.zeros(n, dtype=bool)
    if n > 1:
        contiguous[1:] = np.diff(timestamps) == HOUR_NANOSECONDS

    true_range = np.full(n, np.nan, dtype="float64")
    if n > 1:
        true_range[1:] = np.maximum.reduce(
            [
                high[1:] - low[1:],
                np.abs(high[1:] - close[:-1]),
                np.abs(low[1:] - close[:-1]),
            ]
        )
    prefix = np.concatenate(([0.0], np.cumsum(np.nan_to_num(true_range, nan=0.0))))
    gap_prefix = np.concatenate(([0], np.cumsum(~contiguous, dtype="int64")))
    atr = np.full(n, np.nan, dtype="float64")
    for index in range(ATR_PERIOD + 1, n):
        start = index - ATR_PERIOD
        # Require the 14 true-range bars, their prior closes, and the entry
        # candle itself to form one uninterrupted hourly sequence.
        if gap_prefix[index + 1] - gap_prefix[start] != 0:
            continue
        value = (prefix[index] - prefix[start]) / ATR_PERIOD
        if np.isfinite(value) and value > 0:
            atr[index] = value
    return atr, timestamps, high, low


def _atr_before(frame: pd.DataFrame, index: int) -> float | None:
    if index < ATR_PERIOD + 1:
        return None
    atr, _, _, _ = _atr_series(frame)
    value = atr[index]
    return float(value) if np.isfinite(value) else None


def _resolve_path(
    frame: pd.DataFrame,
    start_index: int,
    direction: Literal["long", "short"],
    entry_price: float,
    atr: float,
    target_atr: float,
    invalidation_atr: float,
    horizon: int,
) -> dict[str, Any]:
    timestamps = pd.DatetimeIndex(frame["timestamp"]).as_unit("ns").asi8
    return _resolve_path_arrays(
        timestamps,
        frame["high"].to_numpy(dtype="float64"),
        frame["low"].to_numpy(dtype="float64"),
        start_index,
        direction,
        entry_price,
        atr,
        target_atr,
        invalidation_atr,
        horizon,
    )


def _resolve_path_arrays(
    timestamps: np.ndarray,
    highs: np.ndarray,
    lows: np.ndarray,
    start_index: int,
    direction: Literal["long", "short"],
    entry_price: float,
    atr: float,
    target_atr: float,
    invalidation_atr: float,
    horizon: int,
) -> dict[str, Any]:
    target = entry_price + atr * target_atr * (1 if direction == "long" else -1)
    invalidation = entry_price - atr * invalidation_atr * (1 if direction == "long" else -1)
    favorable = 0.0
    adverse = 0.0
    observed = 0
    status = "in_progress"
    resolved_at = None
    for index in range(start_index, min(start_index + horizon, len(timestamps))):
        if index > start_index and timestamps[index] - timestamps[index - 1] != HOUR_NANOSECONDS:
            status = "data_gap"
            break
        timestamp = pd.Timestamp(timestamps[index], tz="UTC")
        high, low = float(highs[index]), float(lows[index])
        if direction == "long":
            target_hit, invalidation_hit = high >= target, low <= invalidation
            favorable = max(favorable, (high - entry_price) / atr)
            adverse = max(adverse, (entry_price - low) / atr)
        else:
            target_hit, invalidation_hit = low <= target, high >= invalidation
            favorable = max(favorable, (entry_price - low) / atr)
            adverse = max(adverse, (high - entry_price) / atr)
        observed += 1
        if target_hit and invalidation_hit:
            status = "ambiguous_same_bar"
            resolved_at = timestamp + pd.Timedelta(hours=1)
            break
        if target_hit:
            status = "target_hit"
            resolved_at = timestamp + pd.Timedelta(hours=1)
            break
        if invalidation_hit:
            status = "invalidation_hit"
            resolved_at = timestamp + pd.Timedelta(hours=1)
            break
    else:
        if observed == horizon:
            status = "unresolved"
    return {
        "status": status,
        "resolved_at": resolved_at,
        "bars_observed": observed,
        "favorable_excursion_atr": float(favorable),
        "adverse_excursion_atr": float(adverse),
        "target_price": float(target),
        "invalidation_price": float(invalidation),
    }


def _comparison(
    frame: pd.DataFrame,
    entry_index: int,
    direction: Literal["long", "short"],
    target_atr: float,
    invalidation_atr: float,
    horizon: int,
    settings: Settings,
) -> BiasCheckComparison:
    atr_values, timestamps, highs, lows = _atr_series(frame)
    hours = pd.DatetimeIndex(timestamps, tz="UTC").hour.to_numpy()
    open_prices = frame["open"].to_numpy(dtype="float64")
    current_session = _session(int(hours[entry_index]))
    target_count = 0
    invalidation_count = 0
    ambiguous_count = 0
    unresolved_count = 0
    data_gap_count = 0
    resolved_adverse: list[float] = []
    resolved_bars: list[int] = []
    outcome_count = 0
    for index in range(ATR_PERIOD + 1, entry_index - horizon + 1):
        if _session(int(hours[index])) != current_session:
            continue
        atr = atr_values[index]
        if not np.isfinite(atr):
            continue
        outcome = _resolve_path_arrays(
            timestamps,
            highs,
            lows,
            index,
            direction,
            float(open_prices[index]),
            float(atr),
            target_atr,
            invalidation_atr,
            horizon,
        )
        outcome_count += 1
        if outcome["status"] == "target_hit":
            target_count += 1
        elif outcome["status"] == "invalidation_hit":
            invalidation_count += 1
        elif outcome["status"] == "ambiguous_same_bar":
            ambiguous_count += 1
        elif outcome["status"] == "unresolved":
            unresolved_count += 1
        elif outcome["status"] == "data_gap":
            data_gap_count += 1
        if outcome["status"] in {"target_hit", "invalidation_hit"}:
            resolved_adverse.append(outcome["adverse_excursion_atr"])
            resolved_bars.append(outcome["bars_observed"])
    resolved_count = target_count + invalidation_count
    return BiasCheckComparison(
        session=current_session,
        n=outcome_count,
        target_hits=target_count,
        invalidations=invalidation_count,
        ambiguous=ambiguous_count,
        unresolved=unresolved_count,
        data_gaps=data_gap_count,
        target_rate=_rate(target_count, resolved_count, settings.wilson_z),
        target_rate_bootstrap_95=_bootstrap_rate(
            target_count, resolved_count, settings.random_seed
        ),
        median_bars_to_resolution=(float(np.median(resolved_bars)) if resolved_count else None),
        median_adverse_excursion_atr=(float(np.median(resolved_adverse)) if resolved_count else None),
        definition=BIAS_CHECK_DEFINITION,
    )


def build_bias_check(
    symbol: str,
    direction: Literal["long", "short"],
    entered_at: datetime | str | pd.Timestamp,
    entry_price: float,
    *,
    target_atr: float = 1.0,
    invalidation_atr: float = 1.0,
    horizon: int = 24,
    settings: Settings | None = None,
) -> BiasCheckPayload:
    settings = settings or get_settings()
    if symbol not in settings.symbols:
        raise ValueError(f"Unknown symbol: {symbol}")
    timestamp = _utc_timestamp(entered_at)
    now = pd.Timestamp.now(tz="UTC")
    validation_cutoff = pd.Timestamp(settings.val_end, tz="UTC") + pd.Timedelta(days=1)
    if timestamp > now:
        raise ValueError("entered_at cannot be in the future.")
    if timestamp >= validation_cutoff:
        raise ValueError("entered_at must be within the approved training/validation history.")
    if timestamp.minute or timestamp.second or timestamp.microsecond or timestamp.nanosecond:
        raise ValueError("entered_at must align to an exact UTC 1h candle open.")
    if not np.isfinite(entry_price) or entry_price <= 0:
        raise ValueError("entry_price must be a finite positive number.")
    if not np.isfinite(target_atr) or target_atr <= 0 or target_atr > 5:
        raise ValueError("target_atr must be greater than 0 and at most 5.")
    if not np.isfinite(invalidation_atr) or invalidation_atr <= 0 or invalidation_atr > 5:
        raise ValueError("invalidation_atr must be greater than 0 and at most 5.")
    if horizon < 1 or horizon > 168:
        raise ValueError("horizon must be between 1 and 168 hourly bars.")

    candles, response_as_of, _ = load_analysis_candles(symbol, "1h", None, settings)
    frame = candles.sort_values("timestamp").reset_index(drop=True).copy()
    frame["timestamp"] = pd.to_datetime(frame["timestamp"], utc=True)
    matches = np.flatnonzero(frame["timestamp"].eq(timestamp).to_numpy())
    if not len(matches):
        raise ValueError("No closed historical 1h candle exists at entered_at.")
    entry_index = int(matches[0])
    atr = _atr_before(frame, entry_index)
    result = (
        _resolve_path(
            frame,
            entry_index,
            direction,
            float(entry_price),
            atr,
            target_atr,
            invalidation_atr,
            horizon,
        )
        if atr is not None
        else {
            "status": "insufficient_history",
            "resolved_at": None,
            "bars_observed": 0,
            "favorable_excursion_atr": None,
            "adverse_excursion_atr": None,
            "target_price": None,
            "invalidation_price": None,
        }
    )
    comparison = _comparison(
        frame, entry_index, direction, target_atr, invalidation_atr, horizon, settings
    ) if atr is not None else BiasCheckComparison(
        session=_session(timestamp.hour), n=0, target_hits=0, invalidations=0,
        ambiguous=0, unresolved=0, data_gaps=0, target_rate=_rate(0, 0, settings.wilson_z),
        target_rate_bootstrap_95=BootstrapInterval(low=None, high=None),
        median_bars_to_resolution=None, median_adverse_excursion_atr=None,
        definition=BIAS_CHECK_DEFINITION,
    )
    return BiasCheckPayload(
        symbol=symbol,
        direction=direction,
        entered_at=timestamp.to_pydatetime(),
        entry_price=float(entry_price),
        atr_at_entry=atr,
        target_atr=float(target_atr),
        invalidation_atr=float(invalidation_atr),
        horizon_bars=horizon,
        target_price=result["target_price"],
        invalidation_price=result["invalidation_price"],
        status=result["status"],
        resolved_at=(result["resolved_at"].to_pydatetime() if result["resolved_at"] is not None else None),
        bars_observed=result["bars_observed"],
        favorable_excursion_atr=result["favorable_excursion_atr"],
        adverse_excursion_atr=result["adverse_excursion_atr"],
        comparison=comparison,
        dataset_version=dataset_version(settings),
        as_of=response_as_of.to_pydatetime(),
        note=(
            "Historical candle paths are descriptive. A same-bar target and "
            "invalidation touch is ambiguous; this output is not a trade recommendation."
        ),
    )
