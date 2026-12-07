from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.schemas.evidence import EDUCATIONAL_DISCLAIMER
from app.schemas.statistics import RateStatistic


class BootstrapInterval(BaseModel):
    low: float | None
    high: float | None


class DailyBiasBaseline(BaseModel):
    name: Literal["training_base_rate", "previous_day_persistence"]
    training_bullish_rate: float | None = Field(default=None, ge=0.0, le=1.0)
    validation_accuracy: RateStatistic
    validation_accuracy_bootstrap_95: BootstrapInterval


class DailyBiasPayload(BaseModel):
    symbol: str
    source_timeframe: Literal["1h"] = "1h"
    timezone: Literal["UTC"] = "UTC"
    as_of: datetime
    dataset_version: str
    status: Literal["model_pending", "insufficient_history"]
    train_start: date | None
    train_end: date | None
    validation_start: date | None
    validation_end: date | None
    train_sample_count: int
    validation_sample_count: int
    calibration_start: date | None
    calibration_end: date | None
    calibration_sample_count: int
    evaluation_start: date | None
    evaluation_end: date | None
    evaluation_sample_count: int
    baselines: list[DailyBiasBaseline]
    prediction_probability_bullish: None = None
    model_status: Literal["not_trained", "artifact_unavailable"]
    label_definition: str
    feature_definition: str
    disclaimer: str = EDUCATIONAL_DISCLAIMER


class BiasCheckComparison(BaseModel):
    session: str
    n: int
    target_hits: int
    invalidations: int
    ambiguous: int
    unresolved: int
    data_gaps: int
    target_rate: RateStatistic
    target_rate_bootstrap_95: BootstrapInterval
    median_bars_to_resolution: float | None
    median_adverse_excursion_atr: float | None
    definition: str


class BiasCheckPayload(BaseModel):
    symbol: str
    source_timeframe: Literal["1h"] = "1h"
    direction: Literal["long", "short"]
    entered_at: datetime
    entry_price: float = Field(gt=0, allow_inf_nan=False)
    atr_at_entry: float | None
    target_atr: float
    invalidation_atr: float
    horizon_bars: int
    target_price: float | None
    invalidation_price: float | None
    status: Literal[
        "target_hit",
        "invalidation_hit",
        "ambiguous_same_bar",
        "unresolved",
        "in_progress",
        "data_gap",
        "insufficient_history",
    ]
    resolved_at: datetime | None
    bars_observed: int
    favorable_excursion_atr: float | None
    adverse_excursion_atr: float | None
    comparison: BiasCheckComparison
    dataset_version: str
    as_of: datetime
    note: str
    disclaimer: str = EDUCATIONAL_DISCLAIMER
