from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field

from app.schemas.evidence import EDUCATIONAL_DISCLAIMER


class ModelFeatureDriverPayload(BaseModel):
    feature: str
    impact: float = Field(allow_inf_nan=False)
    scale: str


class ModelPredictionPayload(BaseModel):
    symbol: str
    timeframe: str
    as_of: datetime
    label_horizon_candles: int
    model_family: str
    model_version: str
    dataset_version: str
    probability_up: float = Field(ge=0.0, le=1.0, allow_inf_nan=False)
    calibration_note: str
    feature_driver_evidence: list[ModelFeatureDriverPayload]
    disclaimer: str = EDUCATIONAL_DISCLAIMER


class ValidationModelPayload(BaseModel):
    metrics: dict[str, Any]
    bootstrap_95_percent_intervals: dict[str, dict[str, float | None]]
    seed_metrics_mean_std: dict[str, dict[str, float]] | None = None


class ModelValidationPayload(BaseModel):
    schema_version: str
    symbol: str
    timeframe: str
    label_horizon_candles: int
    dataset_version: str
    train_rows: int
    validation_rows: int
    train_start: datetime
    train_end: datetime
    validation_start: datetime
    validation_end: datetime
    models: dict[str, ValidationModelPayload]
