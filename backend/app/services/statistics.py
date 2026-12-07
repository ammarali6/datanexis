import json
from datetime import date, datetime
from typing import Any

import numpy as np
import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.evidence import EDUCATIONAL_DISCLAIMER
from app.schemas.ohlcv import timeframe_to_timedelta
from app.schemas.statistics import (
    DailyStatisticsPayload,
    DistanceStatistic,
    HourStatistic,
    PeriodStatistic,
    RateStatistic,
    SessionStatistic,
    TargetDirectionStatistic,
    TargetTimeStatistic,
)


MIN_STATISTICAL_SAMPLE = 30
ATR_LOOKBACK_DAYS = 14
SESSION_WINDOWS = (
    ("asia", 0, 8),
    ("london", 8, 13),
    ("new_york", 13, 21),
    ("remainder", 21, 24),
)
VOLATILITY_DEFINITION = (
    "Prior 14 consecutive complete UTC daily true ranges, averaged and divided "
    "by the prior close, expressed as a percentage. The measured day is excluded."
)
MULTIPLE_COMPARISON_WARNING = (
    "Weekday, month, hour, session, and volatility slices involve multiple "
    "comparisons. Treat isolated high rates as descriptive, not as evidence of "
    "a reliable trading edge."
)


def _utc_timestamp(value: datetime | str | pd.Timestamp) -> pd.Timestamp:
    timestamp = pd.Timestamp(value)
    if timestamp.tzinfo is None:
        return timestamp.tz_localize("UTC")
    return timestamp.tz_convert("UTC")


def _load_candles_before(
    symbol: str,
    cutoff: pd.Timestamp,
    settings: Settings,
) -> pd.DataFrame:
    partition = settings.paths.cleaned / symbol.replace("/", "") / "1h"
    if not partition.is_dir():
        raise FileNotFoundError(f"No 1h data found for {symbol} in {partition}.")

    # Monthly partition selection prevents any file after the requested month
    # (and, in particular, the locked test period) from being opened.
    last_allowed_month = (cutoff - pd.Timedelta(nanoseconds=1)).strftime("%Y-%m")
    paths = [
        path
        for path in sorted(partition.glob("*.parquet"))
        if path.stem <= last_allowed_month
    ]
    if not paths:
        raise FileNotFoundError(
            f"No 1h data found for {symbol} before {cutoff.isoformat()}."
        )

    frames: list[pd.DataFrame] = []
    for path in paths:
        frame = pd.read_parquet(
            path,
            filters=[("timestamp", "<", cutoff.to_pydatetime())],
        )
        if not frame.empty:
            frames.append(frame)
    if not frames:
        raise FileNotFoundError(
            f"No 1h candles found for {symbol} before {cutoff.isoformat()}."
        )

    result = pd.concat(frames, ignore_index=True)
    result["timestamp"] = pd.to_datetime(result["timestamp"], utc=True)
    return (
        result.loc[result["timestamp"].lt(cutoff)]
        .sort_values("timestamp")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )


def _dataset_version(settings: Settings) -> str:
    manifest_path = settings.paths.cleaned / "manifest.json"
    if not manifest_path.is_file():
        raise FileNotFoundError(f"Dataset manifest not found: {manifest_path}")
    with manifest_path.open(encoding="utf-8") as manifest_file:
        manifest = json.load(manifest_file)
    version = manifest.get("dataset_version")
    if not isinstance(version, str) or not version:
        raise ValueError(f"Dataset manifest has no dataset_version: {manifest_path}")
    return version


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
    z_squared = z**2
    denominator = 1 + z_squared / n
    center = (rate + z_squared / (2 * n)) / denominator
    margin = (
        z
        * np.sqrt(rate * (1 - rate) / n + z_squared / (4 * n**2))
        / denominator
    )
    return RateStatistic(
        n=n,
        events=events,
        rate=float(rate),
        ci_low=max(0.0, float(center - margin)),
        ci_high=min(1.0, float(center + margin)),
        status="ok",
    )


def _session_for_hour(hour: int) -> str:
    for name, start, end in SESSION_WINDOWS:
        if start <= hour < end:
            return name
    raise ValueError(f"No UTC session is configured for hour {hour}.")


def _daily_candles(
    candles: pd.DataFrame,
    cutoff: pd.Timestamp,
) -> tuple[pd.DataFrame, dict[date, pd.DataFrame], int, int]:
    frame = candles.copy()
    frame["timestamp"] = pd.to_datetime(frame["timestamp"], utc=True)
    frame = frame.sort_values("timestamp").reset_index(drop=True)
    frame["day"] = frame["timestamp"].dt.floor("D")

    daily_records: list[dict[str, Any]] = []
    hourly_by_day: dict[date, pd.DataFrame] = {}
    partial_days = 0
    incomplete_days = 0

    for day_start, group in frame.groupby("day", sort=True):
        day_start = pd.Timestamp(day_start)
        day_date = day_start.date()
        if day_start + pd.Timedelta(days=1) > cutoff:
            partial_days += 1
            continue

        group = group.sort_values("timestamp").reset_index(drop=True)
        expected = pd.date_range(day_start, periods=24, freq="h")
        actual = pd.DatetimeIndex(group["timestamp"])
        if len(group) != 24 or not actual.equals(expected):
            incomplete_days += 1
            continue

        high = float(group["high"].max())
        low = float(group["low"].min())
        high_index = int(np.flatnonzero(group["high"].to_numpy() == high)[0])
        low_index = int(np.flatnonzero(group["low"].to_numpy() == low)[0])
        high_time = pd.Timestamp(group.iloc[high_index]["timestamp"])
        low_time = pd.Timestamp(group.iloc[low_index]["timestamp"])
        daily_records.append(
            {
                "day": day_start,
                "open": float(group.iloc[0]["open"]),
                "high": high,
                "low": low,
                "close": float(group.iloc[-1]["close"]),
                "high_hour": int(high_time.hour),
                "low_hour": int(low_time.hour),
                "high_session": _session_for_hour(int(high_time.hour)),
                "low_session": _session_for_hour(int(low_time.hour)),
            }
        )
        hourly_by_day[day_date] = group

    daily = pd.DataFrame.from_records(daily_records)
    if daily.empty:
        return (
            pd.DataFrame(
                columns=[
                    "day",
                    "open",
                    "high",
                    "low",
                    "close",
                    "high_hour",
                    "low_hour",
                    "high_session",
                    "low_session",
                    "true_range",
                    "previous_close",
                    "segment",
                    "prior_atr",
                    "volatility_pct",
                    "high_distance_atr",
                    "low_distance_atr",
                    "bullish_close",
                    "flat_close",
                    "weekday_number",
                    "month_number",
                ]
            ),
            hourly_by_day,
            partial_days,
            incomplete_days,
        )

    daily = daily.sort_values("day").reset_index(drop=True)
    previous_day = daily["day"].shift(1)
    consecutive = daily["day"].sub(previous_day).eq(pd.Timedelta(days=1))
    previous_close = daily["close"].shift(1).where(consecutive)
    true_range = pd.concat(
        [
            daily["high"] - daily["low"],
            (daily["high"] - previous_close).abs(),
            (daily["low"] - previous_close).abs(),
        ],
        axis=1,
    ).max(axis=1)
    daily["true_range"] = true_range
    daily["previous_close"] = previous_close
    daily["segment"] = (~consecutive).cumsum()
    daily["prior_atr"] = np.nan
    for _, segment in daily.groupby("segment", sort=False):
        prior_atr = segment["true_range"].rolling(
            ATR_LOOKBACK_DAYS,
            min_periods=ATR_LOOKBACK_DAYS,
        ).mean().shift(1)
        daily.loc[segment.index, "prior_atr"] = prior_atr
    daily["volatility_pct"] = (
        daily["prior_atr"] / daily["previous_close"] * 100
    )
    daily["high_distance_atr"] = (
        daily["high"] - daily["open"]
    ) / daily["prior_atr"]
    daily["low_distance_atr"] = (
        daily["open"] - daily["low"]
    ) / daily["prior_atr"]
    daily["bullish_close"] = daily["close"].gt(daily["open"])
    daily["flat_close"] = daily["close"].eq(daily["open"])
    daily["weekday_number"] = daily["day"].dt.day_of_week
    daily["month_number"] = daily["day"].dt.month
    return daily, hourly_by_day, partial_days, incomplete_days


def _period_statistics(
    daily: pd.DataFrame,
    field: str,
    names: list[str],
    z: float,
) -> list[PeriodStatistic]:
    results: list[PeriodStatistic] = []
    start_number = 1 if field == "month_number" else 0
    for number, name in enumerate(names, start=start_number):
        group = daily.loc[daily[field].eq(number)]
        results.append(
            PeriodStatistic(
                period=name,
                n=len(group),
                bullish_close=_rate(
                    int(group["bullish_close"].sum()),
                    len(group),
                    z,
                ),
            )
        )
    return results


def _hour_statistics(daily: pd.DataFrame, field: str, z: float) -> list[HourStatistic]:
    total = len(daily)
    return [
        HourStatistic(
            hour_utc=hour,
            occurrence=_rate(int(daily[field].eq(hour).sum()), total, z),
        )
        for hour in range(24)
    ]


def _distance_statistics(daily: pd.DataFrame) -> DistanceStatistic:
    n = len(daily)
    if n < MIN_STATISTICAL_SAMPLE:
        return DistanceStatistic(
            n=n,
            high_atr_median=None,
            high_atr_p25=None,
            high_atr_p75=None,
            low_atr_median=None,
            low_atr_p25=None,
            low_atr_p75=None,
            status="insufficient_evidence",
        )
    high = daily["high_distance_atr"].to_numpy(dtype="float64")
    low = daily["low_distance_atr"].to_numpy(dtype="float64")
    high_p25, high_p75 = np.quantile(high, [0.25, 0.75])
    low_p25, low_p75 = np.quantile(low, [0.25, 0.75])
    return DistanceStatistic(
        n=n,
        high_atr_median=float(np.median(high)),
        high_atr_p25=float(high_p25),
        high_atr_p75=float(high_p75),
        low_atr_median=float(np.median(low)),
        low_atr_p25=float(low_p25),
        low_atr_p75=float(low_p75),
        status="ok",
    )


def _target_direction(
    daily: pd.DataFrame,
    hourly_by_day: dict[date, pd.DataFrame],
    side: str,
    target_atr: float,
    z: float,
) -> TargetDirectionStatistic:
    hit_times: list[int] = []
    for row in daily.itertuples(index=False):
        hourly = hourly_by_day[row.day.date()]
        target = row.open + row.prior_atr * target_atr
        if side == "lower":
            target = row.open - row.prior_atr * target_atr
            hits = np.flatnonzero(hourly["low"].to_numpy() <= target)
        else:
            hits = np.flatnonzero(hourly["high"].to_numpy() >= target)
        if len(hits):
            # Bars are hourly. Use the first bar close at which the crossing is
            # known; do not infer an intrabar crossing time or order.
            hit_times.append(int(hits[0]) + 1)

    hit_count = len(hit_times)
    return TargetDirectionStatistic(
        hit_rate=_rate(hit_count, len(daily), z),
        median_hours_to_target=(
            float(np.median(hit_times))
            if hit_count >= MIN_STATISTICAL_SAMPLE
            else None
        ),
        hit_time_sample_count=hit_count,
    )


def build_daily_statistics(
    symbol: str,
    as_of: datetime | str | pd.Timestamp | None = None,
    *,
    min_volatility_pct: float | None = None,
    max_volatility_pct: float | None = None,
    target_atr: float = 1.0,
    settings: Settings | None = None,
) -> DailyStatisticsPayload:
    settings = settings or get_settings()
    if symbol not in settings.symbols:
        raise ValueError(f"Unknown symbol: {symbol}")
    if min_volatility_pct is not None and min_volatility_pct < 0:
        raise ValueError("min_volatility_pct must be nonnegative.")
    if max_volatility_pct is not None and max_volatility_pct < 0:
        raise ValueError("max_volatility_pct must be nonnegative.")
    if (
        min_volatility_pct is not None
        and max_volatility_pct is not None
        and min_volatility_pct > max_volatility_pct
    ):
        raise ValueError("min_volatility_pct must not exceed max_volatility_pct.")
    if not np.isfinite(target_atr) or target_atr <= 0 or target_atr > 5:
        raise ValueError("target_atr must be greater than 0 and at most 5.")

    now = pd.Timestamp.now(tz="UTC")
    requested_as_of = now if as_of is None else _utc_timestamp(as_of)
    if requested_as_of > now:
        raise ValueError("The requested time is in the future.")

    # Statistics use only the declared train+validation period. Never open a
    # partition in the locked test interval, even when the request is later.
    validation_end = pd.Timestamp(settings.val_end, tz="UTC") + pd.Timedelta(days=1)
    cutoff = min(requested_as_of, validation_end)
    candles = _load_candles_before(symbol, cutoff, settings)
    close_times = pd.to_datetime(candles["timestamp"], utc=True) + pd.Timedelta(
        timeframe_to_timedelta("1h")
    )
    candles = candles.loc[close_times.le(cutoff)].copy()
    if candles.empty:
        raise FileNotFoundError("No closed 1h candles are available at the requested time.")

    response_as_of = (
        pd.Timestamp(candles.iloc[-1]["timestamp"])
        + pd.Timedelta(timeframe_to_timedelta("1h"))
    )
    daily, hourly_by_day, partial_days, incomplete_days = _daily_candles(
        candles,
        cutoff,
    )
    complete_day_count = len(daily)

    if daily.empty:
        eligible = daily
        warmup_excluded = 0
    else:
        eligible = daily.loc[daily["prior_atr"].notna()].copy()
        warmup_excluded = complete_day_count - len(eligible)

    selected = eligible
    if min_volatility_pct is not None:
        selected = selected.loc[
            selected["volatility_pct"].ge(min_volatility_pct)
        ]
    if max_volatility_pct is not None:
        selected = selected.loc[
            selected["volatility_pct"].le(max_volatility_pct)
        ]
    selected = selected.reset_index(drop=True)
    sample_count = len(selected)
    z = settings.wilson_z

    weekday = _period_statistics(
        selected,
        "weekday_number",
        ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
        z,
    )
    month = _period_statistics(
        selected,
        "month_number",
        [
            "January",
            "February",
            "March",
            "April",
            "May",
            "June",
            "July",
            "August",
            "September",
            "October",
            "November",
            "December",
        ],
        z,
    )
    sessions = [
        SessionStatistic(
            session=name,
            start_hour_utc=start,
            end_hour_utc=end,
            daily_high=_rate(
                int(selected["high_session"].eq(name).sum()),
                sample_count,
                z,
            ),
            daily_low=_rate(
                int(selected["low_session"].eq(name).sum()),
                sample_count,
                z,
            ),
        )
        for name, start, end in SESSION_WINDOWS
    ]

    data_start = None if selected.empty else selected["day"].min().date()
    data_end = None if selected.empty else selected["day"].max().date()
    flat_days = int(selected["flat_close"].sum()) if sample_count else 0
    down_or_flat = int((~selected["bullish_close"]).sum()) if sample_count else 0
    return DailyStatisticsPayload(
        symbol=symbol,
        as_of=response_as_of.to_pydatetime(),
        dataset_version=_dataset_version(settings),
        data_start=data_start,
        data_end=data_end,
        sample_count=sample_count,
        status=(
            "ok"
            if sample_count >= MIN_STATISTICAL_SAMPLE
            else "insufficient_evidence"
        ),
        bullish_close=_rate(
            int(selected["bullish_close"].sum()) if sample_count else 0,
            sample_count,
            z,
        ),
        bearish_or_flat_close=_rate(down_or_flat, sample_count, z),
        flat_days=flat_days,
        weekday=weekday,
        month=month,
        time_of_high_utc=_hour_statistics(selected, "high_hour", z),
        time_of_low_utc=_hour_statistics(selected, "low_hour", z),
        open_range_distance=_distance_statistics(selected),
        target_time=TargetTimeStatistic(
            target_atr=float(target_atr),
            upper=_target_direction(
                selected,
                hourly_by_day,
                "upper",
                target_atr,
                z,
            ),
            lower=_target_direction(
                selected,
                hourly_by_day,
                "lower",
                target_atr,
                z,
            ),
        ),
        sessions=sessions,
        eligible_days_before_volatility_filter=len(eligible),
        excluded_partial_days=partial_days,
        excluded_incomplete_days=incomplete_days,
        excluded_atr_warmup_days=warmup_excluded,
        min_volatility_pct=min_volatility_pct,
        max_volatility_pct=max_volatility_pct,
        volatility_definition=VOLATILITY_DEFINITION,
        multiple_comparison_warning=MULTIPLE_COMPARISON_WARNING,
        disclaimer=EDUCATIONAL_DISCLAIMER,
    )
