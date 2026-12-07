from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel


class RateStatistic(BaseModel):
    n: int
    events: int
    rate: float | None
    ci_low: float | None
    ci_high: float | None
    status: Literal["ok", "insufficient_evidence"]


class PeriodStatistic(BaseModel):
    period: str
    n: int
    bullish_close: RateStatistic


class HourStatistic(BaseModel):
    hour_utc: int
    occurrence: RateStatistic


class SessionStatistic(BaseModel):
    session: str
    start_hour_utc: int
    end_hour_utc: int
    daily_high: RateStatistic
    daily_low: RateStatistic


class DistanceStatistic(BaseModel):
    n: int
    high_atr_median: float | None
    high_atr_p25: float | None
    high_atr_p75: float | None
    low_atr_median: float | None
    low_atr_p25: float | None
    low_atr_p75: float | None
    status: Literal["ok", "insufficient_evidence"]


class TargetDirectionStatistic(BaseModel):
    hit_rate: RateStatistic
    median_hours_to_target: float | None
    hit_time_sample_count: int


class TargetTimeStatistic(BaseModel):
    target_atr: float
    upper: TargetDirectionStatistic
    lower: TargetDirectionStatistic


class DailyStatisticsPayload(BaseModel):
    symbol: str
    source_timeframe: Literal["1h"] = "1h"
    timezone: Literal["UTC"] = "UTC"
    as_of: datetime
    dataset_version: str
    data_start: date | None
    data_end: date | None
    sample_count: int
    status: Literal["ok", "insufficient_evidence"]
    bullish_close: RateStatistic
    bearish_or_flat_close: RateStatistic
    flat_days: int
    weekday: list[PeriodStatistic]
    month: list[PeriodStatistic]
    time_of_high_utc: list[HourStatistic]
    time_of_low_utc: list[HourStatistic]
    open_range_distance: DistanceStatistic
    target_time: TargetTimeStatistic
    sessions: list[SessionStatistic]
    eligible_days_before_volatility_filter: int
    excluded_partial_days: int
    excluded_incomplete_days: int
    excluded_atr_warmup_days: int
    min_volatility_pct: float | None
    max_volatility_pct: float | None
    volatility_definition: str
    multiple_comparison_warning: str
    disclaimer: str
