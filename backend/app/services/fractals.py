from dataclasses import dataclass
from datetime import timedelta
from typing import Any

import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view

from app.core.config import Settings, get_settings
from app.schemas.ohlcv import timeframe_to_timedelta


FRACTAL_METHOD = "z_normalized_close_window_euclidean"
FRACTAL_LABEL = (
    "Historical analog paths describe prior observations; they are not forecasts."
)
FRACTAL_COLUMNS = [
    "timestamp",
    "row_index",
    "distance",
    "forward_return",
    "outcome",
    "is_up",
    "path_atr",
]


@dataclass(frozen=True)
class FractalSearchResult:
    as_of: pd.Timestamp
    duration: timedelta
    window_candles: int
    horizon_candles: int
    query_close: float | None
    query_atr: float | None
    analogs: pd.DataFrame
    unavailable_reason: str | None = None


def _utc_timestamp(value: Any) -> pd.Timestamp:
    timestamp = pd.Timestamp(value)
    if timestamp.tzinfo is None:
        return timestamp.tz_localize("UTC")
    return timestamp.tz_convert("UTC")


def _empty_result(
    *,
    as_of: pd.Timestamp,
    duration: timedelta,
    window_candles: int,
    horizon_candles: int,
    query_close: float | None,
    query_atr: float | None,
    reason: str,
) -> FractalSearchResult:
    return FractalSearchResult(
        as_of=as_of,
        duration=duration,
        window_candles=window_candles,
        horizon_candles=horizon_candles,
        query_close=query_close,
        query_atr=query_atr,
        analogs=pd.DataFrame(columns=FRACTAL_COLUMNS),
        unavailable_reason=reason,
    )


def _z_normalize_rows(values: np.ndarray) -> np.ndarray:
    means = values.mean(axis=1, keepdims=True)
    deviations = values.std(axis=1, keepdims=True)
    safe_deviations = np.where(deviations > 1e-12, deviations, 1.0)
    normalized = (values - means) / safe_deviations
    normalized[deviations[:, 0] <= 1e-12] = 0.0
    return normalized


def _gap_prefix(timestamps: pd.Series, duration: timedelta) -> np.ndarray:
    differences = (
        timestamps.iloc[1:].reset_index(drop=True)
        - timestamps.iloc[:-1].reset_index(drop=True)
    )
    gap_flags = differences.ne(pd.Timedelta(duration)).to_numpy()
    return np.concatenate(([0], np.cumsum(gap_flags, dtype=np.int64)))


def _has_gap(prefix: np.ndarray, start_index: int, end_index: int) -> bool:
    return bool(prefix[end_index] - prefix[start_index])


def find_fractals_in_data(
    features: pd.DataFrame,
    t: Any,
    k: int | None = None,
    settings: Settings | None = None,
) -> FractalSearchResult:
    """Find non-overlapping, z-normalized historical windows with known paths.

    Candidate paths are restricted to closes available before the query window
    begins. Each selected analog contributes its close path normalized by the
    ATR at the analog start; prices are re-anchored to the current query only
    when the response is built by the API.
    """
    settings = settings or get_settings()
    k = settings.analog_k if k is None else k
    if k <= 0:
        raise ValueError("k must be positive.")
    if features.empty:
        raise ValueError("Fractal search requires feature rows.")

    data = (
        features.sort_values("timestamp")
        .drop_duplicates("timestamp", keep="last")
        .reset_index(drop=True)
    )
    target_time = _utc_timestamp(t)
    matching = data.index[pd.to_datetime(data["timestamp"], utc=True) == target_time]
    if len(matching) == 0:
        raise ValueError(f"No feature row exists at timestamp {target_time}.")
    target_index = int(matching[0])

    timeframe = str(data["timeframe"].iloc[target_index])
    if timeframe != settings.primary_timeframe:
        raise ValueError(
            f"Fractal paths are available only on {settings.primary_timeframe}."
        )
    duration = timeframe_to_timedelta(timeframe)
    as_of = target_time + pd.Timedelta(duration)
    window = settings.fractal_window_candles
    horizon = settings.fractal_horizon_candles
    if window < 2 or horizon < 1:
        raise ValueError("Fractal window must be at least 2 and horizon at least 1.")

    close_values = pd.to_numeric(data["close"], errors="coerce").to_numpy(
        dtype="float64"
    )
    atr_column = f"atr_{settings.indicator_periods.atr}"
    if atr_column not in data:
        raise ValueError(f"Fractal search requires {atr_column} values.")
    atr_values = pd.to_numeric(data[atr_column], errors="coerce").to_numpy(
        dtype="float64"
    )
    timestamps = pd.to_datetime(data["timestamp"], utc=True)
    query_close_value = close_values[target_index]
    query_atr_value = atr_values[target_index]
    query_close = (
        float(query_close_value) if np.isfinite(query_close_value) else None
    )
    query_atr = float(query_atr_value) if np.isfinite(query_atr_value) else None

    query_start = target_index - window + 1
    latest_candidate = target_index - window - horizon
    if query_start < 0:
        return _empty_result(
            as_of=as_of,
            duration=duration,
            window_candles=window,
            horizon_candles=horizon,
            query_close=query_close,
            query_atr=query_atr,
            reason="insufficient_query_history",
        )
    if latest_candidate < window - 1:
        return _empty_result(
            as_of=as_of,
            duration=duration,
            window_candles=window,
            horizon_candles=horizon,
            query_close=query_close,
            query_atr=query_atr,
            reason="insufficient_non_overlapping_history",
        )
    if query_close is None or query_atr is None or query_atr <= 0:
        return _empty_result(
            as_of=as_of,
            duration=duration,
            window_candles=window,
            horizon_candles=horizon,
            query_close=query_close,
            query_atr=query_atr,
            reason="query_price_or_atr_unavailable",
        )
    is_warmup = (
        data["is_warmup"].iloc[target_index]
        if "is_warmup" in data
        else False
    )
    if pd.isna(is_warmup) or bool(is_warmup):
        return _empty_result(
            as_of=as_of,
            duration=duration,
            window_candles=window,
            horizon_candles=horizon,
            query_close=query_close,
            query_atr=query_atr,
            reason="query_is_warmup",
        )
    query_gap_flag = (
        data["gap_in_lookback"].iloc[target_index]
        if "gap_in_lookback" in data
        else False
    )
    if pd.isna(query_gap_flag) or bool(query_gap_flag):
        return _empty_result(
            as_of=as_of,
            duration=duration,
            window_candles=window,
            horizon_candles=horizon,
            query_close=query_close,
            query_atr=query_atr,
            reason="gap_in_query_window",
        )

    gap_prefix = _gap_prefix(timestamps, duration)
    if _has_gap(gap_prefix, query_start, target_index):
        return _empty_result(
            as_of=as_of,
            duration=duration,
            window_candles=window,
            horizon_candles=horizon,
            query_close=query_close,
            query_atr=query_atr,
            reason="gap_in_query_window",
        )

    query_window = close_values[query_start : target_index + 1]
    if not np.isfinite(query_window).all():
        return _empty_result(
            as_of=as_of,
            duration=duration,
            window_candles=window,
            horizon_candles=horizon,
            query_close=query_close,
            query_atr=query_atr,
            reason="invalid_query_window",
        )
    query_vector = _z_normalize_rows(query_window.reshape(1, -1))[0]

    candidate_ends = np.arange(window - 1, latest_candidate + 1, dtype=np.int64)
    candidate_windows = sliding_window_view(
        close_values[: latest_candidate + 1], window_shape=window
    )
    candidate_starts = candidate_ends - window + 1
    candidate_path_ends = candidate_ends + horizon
    candidate_atr = atr_values[candidate_ends]
    invalid_close_prefix = np.concatenate(
        ([0], np.cumsum(~np.isfinite(close_values), dtype=np.int64))
    )
    valid = np.isfinite(candidate_windows).all(axis=1)
    valid &= np.isfinite(candidate_atr) & (candidate_atr > 0)
    valid &= (
        gap_prefix[candidate_path_ends] - gap_prefix[candidate_starts]
    ) == 0
    valid &= (
        invalid_close_prefix[candidate_path_ends + 1]
        - invalid_close_prefix[candidate_starts]
    ) == 0
    if "is_warmup" in data:
        candidate_warmup = (
            data["is_warmup"].fillna(True).astype(bool).to_numpy()[candidate_ends]
        )
        valid &= ~candidate_warmup
    if "gap_in_lookback" in data:
        candidate_gap = (
            data["gap_in_lookback"]
            .fillna(True)
            .astype(bool)
            .to_numpy()[candidate_ends]
        )
        valid &= ~candidate_gap
    if not valid.any():
        return _empty_result(
            as_of=as_of,
            duration=duration,
            window_candles=window,
            horizon_candles=horizon,
            query_close=query_close,
            query_atr=query_atr,
            reason="no_complete_gap_free_candidate_paths",
        )

    valid_ends = candidate_ends[valid]
    normalized_candidates = _z_normalize_rows(candidate_windows[valid])
    distances = np.sqrt(np.mean((normalized_candidates - query_vector) ** 2, axis=1))
    ranked_positions = np.argsort(distances, kind="stable")
    selected: list[int] = []
    minimum_spacing = window + horizon
    for position in ranked_positions:
        candidate_index = int(valid_ends[position])
        if any(
            abs(candidate_index - selected_index) < minimum_spacing
            for selected_index in selected
        ):
            continue
        selected.append(candidate_index)
        if len(selected) == k:
            break

    distance_by_index = {
        int(candidate_index): float(distance)
        for candidate_index, distance in zip(valid_ends, distances)
    }
    results: list[dict[str, Any]] = []
    for candidate_index in selected:
        path_end = candidate_index + horizon
        start_close = close_values[candidate_index]
        end_close = close_values[path_end]
        atr_at_start = atr_values[candidate_index]
        raw_path = close_values[candidate_index : path_end + 1]
        path_atr = ((raw_path - start_close) / atr_at_start).astype(float).tolist()
        is_up = bool(end_close > start_close)
        results.append(
            {
                "timestamp": timestamps.iloc[candidate_index],
                "row_index": candidate_index,
                "distance": distance_by_index[candidate_index],
                "forward_return": float(end_close / start_close - 1.0),
                "outcome": "up" if is_up else "down",
                "is_up": is_up,
                "path_atr": path_atr,
            }
        )

    return FractalSearchResult(
        as_of=as_of,
        duration=duration,
        window_candles=window,
        horizon_candles=horizon,
        query_close=query_close,
        query_atr=query_atr,
        analogs=pd.DataFrame(results, columns=FRACTAL_COLUMNS),
    )


def summarize_fractal_paths(
    result: FractalSearchResult,
    settings: Settings | None = None,
) -> list[dict[str, Any]]:
    settings = settings or get_settings()
    groups: list[dict[str, Any]] = []
    for outcome in ("up", "down"):
        records = result.analogs.loc[result.analogs["outcome"] == outcome]
        n = len(records)
        paths = (
            np.asarray(records["path_atr"].tolist(), dtype="float64")
            if n
            else np.empty((0, result.horizon_candles + 1), dtype="float64")
        )
        points: list[dict[str, Any]] = []
        if n and result.query_close is not None and result.query_atr is not None:
            for step in range(result.horizon_candles + 1):
                q25, median, q75 = np.quantile(paths[:, step], [0.25, 0.5, 0.75])
                points.append(
                    {
                        "step": step,
                        "timestamp": result.as_of + step * pd.Timedelta(result.duration),
                        "median_atr_multiple": float(median),
                        "q25_atr_multiple": float(q25),
                        "q75_atr_multiple": float(q75),
                        "median_price": float(result.query_close + median * result.query_atr),
                        "q25_price": float(result.query_close + q25 * result.query_atr),
                        "q75_price": float(result.query_close + q75 * result.query_atr),
                    }
                )
        groups.append(
            {
                "outcome": outcome,
                "n": n,
                "status": (
                    "ok" if n >= settings.analog_min_samples else "insufficient_evidence"
                ),
                "path": points,
            }
        )
    return groups
