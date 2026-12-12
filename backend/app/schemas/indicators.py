from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.evidence import EDUCATIONAL_DISCLAIMER


ParameterType = Literal["integer", "number", "boolean", "enum"]
RenderType = Literal["line", "histogram", "area", "points"]
PlacementType = Literal["overlay", "pane"]
IndicatorUnit = Literal["price", "value", "volume", "percent"]
ParameterValue = int | float | str | bool


class IndicatorParameterPayload(BaseModel):
    id: str
    type: ParameterType
    default: ParameterValue
    min: float | None = None
    max: float | None = None
    options: list[str] | None = None


class IndicatorOutputPayload(BaseModel):
    id: str
    name: str
    render: RenderType
    placement: PlacementType
    unit: IndicatorUnit


class IndicatorDefinitionPayload(BaseModel):
    id: str
    name: str
    description: str
    parameters: list[IndicatorParameterPayload]
    outputs: list[IndicatorOutputPayload]


class IndicatorRegistryPayload(BaseModel):
    schema_version: str
    indicators: list[IndicatorDefinitionPayload]


class IndicatorSelectionPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str = Field(min_length=1, max_length=64)
    instance_id: str = Field(min_length=1, max_length=64)
    params: dict[str, ParameterValue]


class IndicatorSeriesRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol: str
    timeframe: str
    limit: int = Field(default=500, ge=1, le=10000)
    end: datetime | None = None
    indicators: list[IndicatorSelectionPayload] = Field(min_length=1, max_length=24)


class IndicatorExplanationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    symbol: str
    timeframe: str
    as_of: datetime | None = None
    indicators: list[IndicatorSelectionPayload] = Field(min_length=1, max_length=24)


class IndicatorPointPayload(BaseModel):
    timestamp: datetime
    value: float | None


class IndicatorOutputSeriesPayload(BaseModel):
    output_id: str
    points: list[IndicatorPointPayload]


class IndicatorInstanceSeriesPayload(BaseModel):
    indicator_id: str
    instance_id: str
    outputs: list[IndicatorOutputSeriesPayload]


class IndicatorSeriesPayload(BaseModel):
    symbol: str
    timeframe: str
    as_of: datetime
    dataset_version: str
    series: list[IndicatorInstanceSeriesPayload]


class IndicatorExplanationSectionPayload(BaseModel):
    indicator_id: str
    text: str


class IndicatorExplanationPayload(BaseModel):
    symbol: str
    timeframe: str
    as_of: datetime
    sections: list[IndicatorExplanationSectionPayload]
    disclaimer: str = EDUCATIONAL_DISCLAIMER
