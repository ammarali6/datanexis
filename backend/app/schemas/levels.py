from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

from app.schemas.evidence import EDUCATIONAL_DISCLAIMER


class DailyPivotPoint(BaseModel):
    label: Literal["P1", "P2"]
    pivot_type: Literal["high", "low"]
    price: float
    zone_lower: float
    zone_upper: float
    zone_definition: Literal["pivot_candle_high_low"]
    pivot_time: datetime
    confirmed_at: datetime


class ReferenceLevel(BaseModel):
    level_id: str
    level_type: str
    label: str
    price: float
    source_timeframe: Literal["1h"]
    source_range_start: datetime
    source_range_end: datetime
    source_range_label: str
    source_complete: bool
    known_at: datetime


class FibonacciAnchor(BaseModel):
    pivot_type: Literal["high", "low"]
    price: float
    pivot_time: datetime
    confirmed_at: datetime


class FibonacciLevel(BaseModel):
    ratio: float
    label: str
    price: float


class FibonacciPayload(BaseModel):
    status: Literal["available", "unavailable"]
    direction: Literal["up", "down"] | None
    source_range_label: str | None
    first_anchor: FibonacciAnchor | None
    second_anchor: FibonacciAnchor | None
    levels: list[FibonacciLevel]
    includes_optional_levels: bool


class KeyLevelsPayload(BaseModel):
    symbol: str
    source_timeframe: Literal["1h"] = "1h"
    as_of: datetime
    dataset_version: str
    utc_day: date
    daily_pivot_status: Literal["complete", "partial", "no_pivots"]
    daily_pivots: list[DailyPivotPoint]
    reference_levels: list[ReferenceLevel]
    fibonacci: FibonacciPayload
    disclaimer: str = EDUCATIONAL_DISCLAIMER


class VolumeProfileBin(BaseModel):
    index: int
    price_low: float
    price_high: float
    allocated_volume: float
    volume_share: float


class VolumeProfileLevel(BaseModel):
    label: str
    price: float
    bin_low: float
    bin_high: float
    allocated_volume: float
    volume_share: float


class VolumeProfilePayload(BaseModel):
    symbol: str
    timeframe: Literal["4h", "1d"]
    as_of: datetime
    dataset_version: str
    requested_range_start: datetime
    source_range_start: datetime
    source_range_end: datetime
    source_range_label: str
    source_candle_count: int
    expected_candle_count: int
    missing_candle_count: int
    source_complete: bool
    source_volume: float
    allocated_volume: float
    volume_conservation_error: float
    value_area_fraction: float
    bin_count: int
    price_low: float
    price_high: float
    poc: VolumeProfileLevel
    vah: VolumeProfileLevel
    val: VolumeProfileLevel
    high_volume_nodes: list[VolumeProfileLevel]
    low_volume_nodes: list[VolumeProfileLevel]
    bins: list[VolumeProfileBin]
    disclaimer: str = EDUCATIONAL_DISCLAIMER


class ProfileReactionScore(BaseModel):
    label: Literal["POC", "VAH", "VAL"]
    eligible_snapshot_count: int
    no_touch_count: int
    touch_count: int
    sample_count: int
    positive_count: int
    negative_count: int
    unresolved_count: int
    positive_rate: float | None
    ci_low: float | None
    ci_high: float | None
    status: Literal["ok", "insufficient_evidence"]


class ProfileReactionsPayload(BaseModel):
    symbol: str
    timeframe: Literal["4h", "1d"]
    as_of: datetime
    dataset_version: str
    lookback_days: int
    snapshot_interval_days: int
    first_snapshot_at: datetime | None
    last_snapshot_at: datetime | None
    candidate_snapshot_count: int
    eligible_snapshot_count: int
    excluded_incomplete_profile_count: int
    excluded_incomplete_outcome_count: int
    scores: list[ProfileReactionScore]
    status: Literal["ok", "insufficient_evidence"]
    disclaimer: str = EDUCATIONAL_DISCLAIMER
