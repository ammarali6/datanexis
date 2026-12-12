from collections.abc import Mapping
from datetime import datetime
from typing import Any

import numpy as np
import pandas as pd

from app.core.config import Settings
from app.schemas.indicators import (
    IndicatorDefinitionPayload,
    IndicatorExplanationPayload,
    IndicatorExplanationRequest,
    IndicatorExplanationSectionPayload,
    IndicatorInstanceSeriesPayload,
    IndicatorOutputPayload,
    IndicatorOutputSeriesPayload,
    IndicatorParameterPayload,
    IndicatorPointPayload,
    IndicatorRegistryPayload,
    IndicatorSelectionPayload,
    IndicatorSeriesPayload,
    IndicatorSeriesRequest,
)
from app.services.history import dataset_version, load_analysis_candles


SCHEMA_VERSION = "1"
MAX_INDICATORS = 24

REGISTRY = IndicatorRegistryPayload(
    schema_version=SCHEMA_VERSION,
    indicators=[
        IndicatorDefinitionPayload(
            id="ema",
            name="Exponential Moving Average",
            description="Server-computed EMA over closed candle closes.",
            parameters=[
                IndicatorParameterPayload(
                    id="period", type="integer", default=20, min=1, max=500
                )
            ],
            outputs=[
                IndicatorOutputPayload(
                    id="value",
                    name="EMA",
                    render="line",
                    placement="overlay",
                    unit="price",
                )
            ],
        ),
        IndicatorDefinitionPayload(
            id="rsi",
            name="Relative Strength Index",
            description="Server-computed Wilder RSI oscillator (0 to 100).",
            parameters=[
                IndicatorParameterPayload(
                    id="period", type="integer", default=14, min=2, max=200
                )
            ],
            outputs=[
                IndicatorOutputPayload(
                    id="value",
                    name="RSI",
                    render="line",
                    placement="pane",
                    unit="value",
                )
            ],
        ),
        IndicatorDefinitionPayload(
            id="macd",
            name="MACD",
            description="EMA convergence/divergence line, signal line, and histogram.",
            parameters=[
                IndicatorParameterPayload(
                    id="fast", type="integer", default=12, min=2, max=100
                ),
                IndicatorParameterPayload(
                    id="slow", type="integer", default=26, min=3, max=200
                ),
                IndicatorParameterPayload(
                    id="signal", type="integer", default=9, min=2, max=100
                ),
            ],
            outputs=[
                IndicatorOutputPayload(
                    id="macd",
                    name="MACD",
                    render="line",
                    placement="pane",
                    unit="value",
                ),
                IndicatorOutputPayload(
                    id="signal",
                    name="Signal",
                    render="line",
                    placement="pane",
                    unit="value",
                ),
                IndicatorOutputPayload(
                    id="histogram",
                    name="Histogram",
                    render="histogram",
                    placement="pane",
                    unit="value",
                ),
            ],
        ),
        IndicatorDefinitionPayload(
            id="bollinger",
            name="Bollinger Bands",
            description="Server-computed upper, middle, and lower rolling price bands.",
            parameters=[
                IndicatorParameterPayload(
                    id="period", type="integer", default=20, min=2, max=200
                ),
                IndicatorParameterPayload(
                    id="std", type="number", default=2, min=0.5, max=5
                ),
            ],
            outputs=[
                IndicatorOutputPayload(
                    id="upper",
                    name="Upper",
                    render="line",
                    placement="overlay",
                    unit="price",
                ),
                IndicatorOutputPayload(
                    id="middle",
                    name="Middle",
                    render="line",
                    placement="overlay",
                    unit="price",
                ),
                IndicatorOutputPayload(
                    id="lower",
                    name="Lower",
                    render="line",
                    placement="overlay",
                    unit="price",
                ),
            ],
        ),
        IndicatorDefinitionPayload(
            id="atr",
            name="Average True Range",
            description="Server-computed Wilder-smoothed true range.",
            parameters=[
                IndicatorParameterPayload(
                    id="period", type="integer", default=14, min=2, max=200
                )
            ],
            outputs=[
                IndicatorOutputPayload(
                    id="value",
                    name="ATR",
                    render="line",
                    placement="pane",
                    unit="price",
                )
            ],
        ),
        IndicatorDefinitionPayload(
            id="volume",
            name="Volume",
            description="Closed-candle base asset volume.",
            parameters=[],
            outputs=[
                IndicatorOutputPayload(
                    id="value",
                    name="Volume",
                    render="histogram",
                    placement="pane",
                    unit="volume",
                )
            ],
        ),
    ],
)

DEFINITIONS = {definition.id: definition for definition in REGISTRY.indicators}


def _validate_selections(
    selections: list[IndicatorSelectionPayload],
) -> list[dict[str, Any]]:
    if len(selections) > MAX_INDICATORS:
        raise ValueError(
            f"At most {MAX_INDICATORS} indicator instances may be requested."
        )
    seen: set[str] = set()
    validated: list[dict[str, Any]] = []
    for selection in selections:
        if selection.instance_id in seen:
            raise ValueError(f"Duplicate instance_id: {selection.instance_id}.")
        seen.add(selection.instance_id)
        definition = DEFINITIONS.get(selection.id)
        if definition is None:
            raise ValueError(f"Unknown indicator id: {selection.id}.")
        parameter_schemas = {
            parameter.id: parameter for parameter in definition.parameters
        }
        unknown = sorted(set(selection.params) - set(parameter_schemas))
        if unknown:
            raise ValueError(
                f"Unsupported parameter(s) for {selection.id}: {', '.join(unknown)}."
            )
        normalized: dict[str, Any] = {}
        for name, schema in parameter_schemas.items():
            if name not in selection.params:
                raise ValueError(f'Missing parameter "{name}" for {selection.id}.')
            value = selection.params[name]
            if schema.type == "integer":
                if isinstance(value, bool) or not isinstance(value, int):
                    raise ValueError(
                        f'Parameter "{name}" for {selection.id} must be an integer.'
                    )
            elif schema.type == "number":
                if (
                    isinstance(value, bool)
                    or not isinstance(value, (int, float))
                    or not np.isfinite(value)
                ):
                    raise ValueError(
                        f'Parameter "{name}" for {selection.id} '
                        "must be a finite number."
                    )
            elif schema.type == "boolean" and not isinstance(value, bool):
                raise ValueError(
                    f'Parameter "{name}" for {selection.id} must be a boolean.'
                )
            elif schema.type == "enum" and (
                not isinstance(value, str) or value not in (schema.options or [])
            ):
                raise ValueError(
                    f'Parameter "{name}" for {selection.id} '
                    "must be one of the allowed options."
                )
            if isinstance(value, (int, float)) and not isinstance(value, bool):
                if schema.min is not None and value < schema.min:
                    raise ValueError(
                        f'Parameter "{name}" for {selection.id} '
                        f"must be at least {schema.min:g}."
                    )
                if schema.max is not None and value > schema.max:
                    raise ValueError(
                        f'Parameter "{name}" for {selection.id} '
                        f"must be at most {schema.max:g}."
                    )
            normalized[name] = value
        if selection.id == "macd" and normalized["fast"] >= normalized["slow"]:
            raise ValueError('MACD "fast" must be smaller than "slow".')
        validated.append(
            {
                "id": selection.id,
                "instance_id": selection.instance_id,
                "params": normalized,
            }
        )
    return validated


def _finite_series(values: pd.Series) -> list[float | None]:
    return [
        float(value) if np.isfinite(value) else None
        for value in values.to_numpy(dtype="float64")
    ]


def _compute_outputs(
    frame: pd.DataFrame,
    indicator_id: str,
    params: Mapping[str, Any],
) -> dict[str, pd.Series]:
    close = frame["close"].astype("float64")
    index = np.arange(len(frame))
    if indicator_id == "ema":
        period = params["period"]
        value = close.ewm(span=period, adjust=False).mean()
        return {"value": value.where(index >= period - 1)}
    if indicator_id == "rsi":
        period = params["period"]
        change = close.diff()
        gain = change.clip(lower=0).ewm(alpha=1 / period, adjust=False).mean()
        loss = -change.clip(upper=0).ewm(alpha=1 / period, adjust=False).mean()
        relative_strength = gain / loss
        value = 100 - 100 / (1 + relative_strength)
        return {"value": value.where(index >= period)}
    if indicator_id == "macd":
        fast, slow, signal_period = params["fast"], params["slow"], params["signal"]
        macd = close.ewm(span=fast, adjust=False).mean() - close.ewm(
            span=slow, adjust=False
        ).mean()
        macd = macd.where(index >= slow - 1)
        signal = macd.ewm(span=signal_period, adjust=False).mean()
        signal = signal.where(index >= slow + signal_period - 2)
        return {"macd": macd, "signal": signal, "histogram": macd - signal}
    if indicator_id == "bollinger":
        period, deviations = params["period"], params["std"]
        middle = close.rolling(window=period).mean()
        deviation = close.rolling(window=period).std(ddof=0)
        return {
            "upper": middle + deviations * deviation,
            "middle": middle,
            "lower": middle - deviations * deviation,
        }
    if indicator_id == "atr":
        period = params["period"]
        previous_close = close.shift(1)
        high = frame["high"].astype("float64")
        low = frame["low"].astype("float64")
        true_range = pd.concat(
            [
                high - low,
                (high - previous_close).abs(),
                (low - previous_close).abs(),
            ],
            axis=1,
        ).max(axis=1)
        value = true_range.ewm(alpha=1 / period, adjust=False).mean()
        return {"value": value.where(index >= period - 1)}
    if indicator_id == "volume":
        return {"value": frame["volume"].astype("float64")}
    raise ValueError(f"Unknown indicator id: {indicator_id}.")


def _load_frame(
    symbol: str,
    timeframe: str,
    as_of: datetime | None,
    settings: Settings,
) -> tuple[pd.DataFrame, pd.Timestamp, str]:
    frame, effective_as_of, _ = load_analysis_candles(
        symbol, timeframe, as_of, settings
    )
    return frame, effective_as_of, dataset_version(settings)


def build_indicator_series(
    payload: IndicatorSeriesRequest,
    settings: Settings,
) -> IndicatorSeriesPayload:
    selections = _validate_selections(payload.indicators)
    frame, effective_as_of, version = _load_frame(
        payload.symbol, payload.timeframe, payload.end, settings
    )
    output_frame = frame.tail(payload.limit).reset_index(drop=True)
    timestamps = pd.to_datetime(output_frame["timestamp"], utc=True).tolist()
    series: list[IndicatorInstanceSeriesPayload] = []
    for selection in selections:
        outputs = _compute_outputs(frame, selection["id"], selection["params"])
        output_items = [
            IndicatorOutputSeriesPayload(
                output_id=output_id,
                points=[
                    IndicatorPointPayload(
                        timestamp=timestamp.to_pydatetime(), value=value
                    )
                    for timestamp, value in zip(
                        timestamps,
                        _finite_series(
                            values.tail(payload.limit).reset_index(drop=True)
                        ),
                    )
                ],
            )
            for output_id, values in outputs.items()
        ]
        series.append(
            IndicatorInstanceSeriesPayload(
                indicator_id=selection["id"],
                instance_id=selection["instance_id"],
                outputs=output_items,
            )
        )
    return IndicatorSeriesPayload(
        symbol=payload.symbol,
        timeframe=payload.timeframe,
        as_of=effective_as_of.to_pydatetime(),
        dataset_version=version,
        series=series,
    )


def build_indicator_explanation(
    payload: IndicatorExplanationRequest,
    settings: Settings,
) -> IndicatorExplanationPayload:
    selections = _validate_selections(payload.indicators)
    frame, effective_as_of, _ = _load_frame(
        payload.symbol, payload.timeframe, payload.as_of, settings
    )
    as_of_text = effective_as_of.isoformat()
    sections: list[IndicatorExplanationSectionPayload] = []
    labels = {
        "ema": "EMA",
        "rsi": "RSI",
        "macd": "MACD",
        "bollinger": "Bollinger Bands",
        "atr": "ATR",
        "volume": "Volume",
    }
    for selection in selections:
        outputs = _compute_outputs(frame, selection["id"], selection["params"])
        readings: list[str] = []
        for output_id, values in outputs.items():
            finite = values[np.isfinite(values)]
            if finite.empty:
                continue
            label = "value" if output_id == "value" else output_id
            readings.append(f"{label} {float(finite.iloc[-1]):.8g}")
        name = labels[selection["id"]]
        if readings:
            text = (
                f"{name} instance {selection['instance_id']} "
                f"(parameters {selection['params']}) has latest "
                f"closed-candle reading(s): {', '.join(readings)} "
                f"at {as_of_text} UTC. These are historical indicator "
                "values, not probabilities or trading instructions."
            )
        else:
            text = (
                f"{name} instance {selection['instance_id']} "
                f"(parameters {selection['params']}) "
                f"has no valid reading after its warm-up period as of {as_of_text} UTC."
            )
        sections.append(
            IndicatorExplanationSectionPayload(
                indicator_id=selection["id"], text=text
            )
        )
    return IndicatorExplanationPayload(
        symbol=payload.symbol,
        timeframe=payload.timeframe,
        as_of=effective_as_of.to_pydatetime(),
        sections=sections,
    )
