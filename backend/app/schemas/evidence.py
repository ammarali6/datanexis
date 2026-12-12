from datetime import datetime
from typing import Any

from pydantic import BaseModel


EDUCATIONAL_DISCLAIMER = (
    "For educational use only. This dashboard presents historical calculations "
    "and is not financial advice."
)


class CandlePayload(BaseModel):
    timestamp: datetime
    open: float
    high: float
    low: float
    close: float
    volume: float


class IndicatorPayload(BaseModel):
    ema_20: float | None
    ema_50: float | None
    rsi_14: float | None
    atr_14: float | None
    bollinger_upper: float | None
    bollinger_middle: float | None
    bollinger_lower: float | None
    percent_b: float | None
    bandwidth: float | None


class PivotPayload(BaseModel):
    price: float | None
    time: datetime | None


class StructurePayload(BaseModel):
    trend_state: str
    last_high_structure: str | None
    last_low_structure: str | None
    bullish_bos: bool
    bearish_bos: bool
    last_confirmed_pivot_high: PivotPayload
    last_confirmed_pivot_low: PivotPayload


class LevelsPayload(BaseModel):
    previous_week_high: float | None
    previous_week_low: float | None
    previous_week_close: float | None
    close_to_previous_week_high_atr: float | None
    close_to_previous_week_low_atr: float | None
    close_to_previous_week_close_atr: float | None


class FvgPayload(BaseModel):
    lower: float | None
    upper: float | None
    status: str | None
    time: datetime | None


class LiquidityPayload(BaseModel):
    equal_highs: bool
    equal_highs_level: float | None
    equal_highs_pivot_count: int | None
    equal_lows: bool
    equal_lows_level: float | None
    equal_lows_pivot_count: int | None


class ZonePayload(BaseModel):
    lower: float
    upper: float
    touch_count: int
    last_touch_time: datetime | None
    type: str


class AnalogsPayload(BaseModel):
    n: int
    up_share: float | None
    ci_low: float | None
    ci_high: float | None
    median_forward_return: float | None
    status: str
    nearest_analog_timestamps: list[datetime]


class DataQualityPayload(BaseModel):
    is_warmup: bool
    gap_in_lookback: bool


class EvidencePayload(BaseModel):
    schema_version: str
    symbol: str
    timeframe: str
    as_of: datetime
    generated_at: datetime
    source: str
    dataset_version: str
    latest_candle: CandlePayload
    indicators: IndicatorPayload
    structure: StructurePayload
    levels: LevelsPayload
    imbalance: dict[str, FvgPayload]
    liquidity: LiquidityPayload
    zones: list[ZonePayload]
    analogs: AnalogsPayload
    data_quality: DataQualityPayload
    models: dict[str, Any] | None = None
    disclaimer: str = EDUCATIONAL_DISCLAIMER


class HealthPayload(BaseModel):
    status: str


class SymbolsPayload(BaseModel):
    symbols: list[str]
    timeframes: list[str]


class TimeframeAvailabilityPayload(BaseModel):
    timeframe: str
    available: bool
    earliest_closed_at: datetime | None
    latest_closed_at: datetime | None


class SymbolAvailabilityPayload(BaseModel):
    symbol: str
    available_timeframes: list[str]
    timeframes: list[TimeframeAvailabilityPayload]


class SymbolsAvailabilityPayload(BaseModel):
    dataset_version: str | None
    history_cutoff: datetime
    symbols: list[SymbolAvailabilityPayload]


class RowsPayload(BaseModel):
    symbol: str
    timeframe: str
    as_of: datetime
    rows: list[dict[str, Any]]


class ZonesResponsePayload(BaseModel):
    symbol: str
    timeframe: str
    as_of: datetime
    zones: list[ZonePayload]


class AnalogRecordPayload(BaseModel):
    timestamp: datetime
    distance: float
    forward_return: float
    outcome: str
    is_up: bool


class AnalogsResponsePayload(BaseModel):
    symbol: str
    timeframe: str
    as_of: datetime
    summary: AnalogsPayload
    analogs: list[AnalogRecordPayload]


class FractalAnalogPathPointPayload(BaseModel):
    step: int
    timestamp: datetime
    atr_multiple: float
    price: float


class FractalDistributionPointPayload(BaseModel):
    step: int
    timestamp: datetime
    median_atr_multiple: float
    q25_atr_multiple: float
    q75_atr_multiple: float
    median_price: float
    q25_price: float
    q75_price: float


class FractalAnalogRecordPayload(BaseModel):
    timestamp: datetime
    distance: float
    forward_return: float
    outcome: str
    is_up: bool
    path: list[FractalAnalogPathPointPayload]


class FractalPathGroupPayload(BaseModel):
    outcome: str
    n: int
    status: str
    path: list[FractalDistributionPointPayload]


class FractalsResponsePayload(BaseModel):
    schema_version: str
    dataset_version: str
    symbol: str
    timeframe: str
    as_of: datetime
    method: str
    window_candles: int
    horizon_candles: int
    status: str
    summary: AnalogsPayload
    analogs: list[FractalAnalogRecordPayload]
    outcome_groups: list[FractalPathGroupPayload]
    label: str
    disclaimer: str = EDUCATIONAL_DISCLAIMER
    unavailable_reason: str | None = None
