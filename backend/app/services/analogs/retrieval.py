from datetime import timedelta
from typing import Any

import numpy as np
import pandas as pd
from sklearn.neighbors import NearestNeighbors

from app.core.config import Settings, get_settings
from app.schemas.ohlcv import timeframe_to_timedelta
from app.services.analogs.vectors import (
    build_feature_vectors,
    load_feature_data,
)


ANALOG_COLUMNS = [
    "timestamp",
    "row_index",
    "distance",
    "forward_return",
    "outcome",
    "is_up",
]


def _empty_analogs() -> pd.DataFrame:
    return pd.DataFrame(columns=ANALOG_COLUMNS)


def _utc_timestamp(value: Any) -> pd.Timestamp:
    timestamp = pd.Timestamp(value)
    if timestamp.tzinfo is None:
        return timestamp.tz_localize("UTC")
    return timestamp.tz_convert("UTC")


def _window_has_gap(
    timestamps: pd.Series,
    start_index: int,
    horizon: int,
    duration: timedelta,
) -> bool:
    future_window = timestamps.iloc[start_index + 1 : start_index + horizon + 1]
    previous = timestamps.iloc[start_index : start_index + horizon]
    differences = future_window.reset_index(drop=True) - previous.reset_index(
        drop=True
    )
    return bool((differences != pd.Timedelta(duration)).any())


def find_analogs_in_data(
    features: pd.DataFrame,
    t: Any,
    k: int | None = None,
    settings: Settings | None = None,
    scaler_path: str | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    k = settings.analog_k if k is None else k
    if k <= 0:
        raise ValueError("k must be positive.")

    data = features.sort_values("timestamp").reset_index(drop=True)
    target_time = _utc_timestamp(t)
    matching = data.index[data["timestamp"] == target_time]
    if len(matching) == 0:
        raise ValueError(f"No feature row exists at timestamp {target_time}.")
    target_index = int(matching[0])

    timeframe = str(data["timeframe"].iloc[target_index])
    duration = timeframe_to_timedelta(timeframe)
    as_of = target_time + pd.Timedelta(duration)
    vectors = build_feature_vectors(
        data,
        settings,
        scaler_path=scaler_path,
        as_of=as_of,
    )
    target_vector = vectors.loc[vectors["_row_index"] == target_index]
    if target_vector.empty:
        return _empty_analogs()

    exclusion = max(
        settings.label_horizon_candles,
        settings.analog_recent_exclusion_candles,
    )
    latest_candidate_index = target_index - exclusion
    candidate_vectors = vectors.loc[
        vectors["_row_index"] <= latest_candidate_index
    ].copy()
    horizon = settings.label_horizon_candles
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    closes = pd.to_numeric(data["close"], errors="coerce").to_numpy()
    eligible_candidates: list[dict[str, Any]] = []

    for candidate_index_value in candidate_vectors["_row_index"].to_numpy():
        candidate_index = int(candidate_index_value)
        outcome_index = candidate_index + horizon
        if outcome_index > target_index or outcome_index >= len(data):
            continue
        if _window_has_gap(timestamps, candidate_index, horizon, duration):
            continue

        start_close = closes[candidate_index]
        end_close = closes[outcome_index]
        forward_return = end_close / start_close - 1
        is_up = bool(end_close > start_close)
        eligible_candidates.append(
            {
                "timestamp": timestamps.iloc[candidate_index],
                "row_index": candidate_index,
                "forward_return": float(forward_return),
                "outcome": "up" if is_up else "down",
                "is_up": is_up,
            }
        )

    if not eligible_candidates:
        return _empty_analogs()

    candidate_indices = [candidate["row_index"] for candidate in eligible_candidates]
    feature_columns = [
        column
        for column in vectors.columns
        if column not in ("timestamp", "_row_index")
    ]
    candidate_matrix = vectors.set_index("_row_index").loc[
        candidate_indices, feature_columns
    ]
    query_vector = target_vector[feature_columns]
    neighbor_count = min(
        k * settings.analog_candidate_multiplier,
        len(candidate_matrix),
    )
    neighbors = NearestNeighbors(
        n_neighbors=neighbor_count,
        metric="euclidean",
    )
    neighbors.fit(candidate_matrix)
    distances, positions = neighbors.kneighbors(query_vector)

    results: list[dict[str, Any]] = []
    selected_indices: list[int] = []
    for distance, position in zip(distances[0], positions[0]):
        record = eligible_candidates[int(position)].copy()
        row_index = int(record["row_index"])
        if any(
            abs(row_index - selected_index) < settings.analog_min_spacing_candles
            for selected_index in selected_indices
        ):
            continue
        record["distance"] = float(distance)
        results.append(record)
        selected_indices.append(row_index)
        if len(results) == k:
            break
    return pd.DataFrame(results, columns=ANALOG_COLUMNS)


def find_analogs(
    symbol: str,
    timeframe: str,
    t: Any,
    k: int | None = None,
    settings: Settings | None = None,
    scaler_path: str | None = None,
) -> pd.DataFrame:
    settings = settings or get_settings()
    if timeframe != settings.primary_timeframe:
        raise ValueError(
            f"Analogs are available only on {settings.primary_timeframe}."
        )
    target_as_of = _utc_timestamp(t) + pd.Timedelta(
        timeframe_to_timedelta(timeframe)
    )
    features = load_feature_data(symbol, timeframe, settings, as_of=target_as_of)
    return find_analogs_in_data(
        features,
        t,
        k=k,
        settings=settings,
        scaler_path=scaler_path,
    )
