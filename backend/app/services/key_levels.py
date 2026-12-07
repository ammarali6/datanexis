from datetime import date, timedelta

import pandas as pd

from app.core.config import Settings, get_settings
from app.schemas.levels import (
    DailyPivotPoint,
    FibonacciAnchor,
    FibonacciLevel,
    FibonacciPayload,
    KeyLevelsPayload,
    ReferenceLevel,
)
from app.services.history import dataset_version, load_analysis_candles
from app.services.features.pivots import PIVOT_COLUMNS, add_pivots
from app.schemas.ohlcv import timeframe_to_timedelta


DEFAULT_FIBONACCI_RATIOS = (0.5, 0.618, 0.75)
OPTIONAL_FIBONACCI_RATIOS = (0.236, 0.382, 0.786)


def _anchor(row: pd.Series) -> FibonacciAnchor:
    return FibonacciAnchor(
        pivot_type=str(row["type"]),
        price=float(row["price"]),
        pivot_time=pd.Timestamp(row["pivot_time"]).to_pydatetime(),
        confirmed_at=pd.Timestamp(row["confirmed_time"]).to_pydatetime(),
    )


def _pivot_point(
    row: pd.Series,
    label: str,
    candles: pd.DataFrame,
) -> DailyPivotPoint:
    pivot_time = pd.Timestamp(row["pivot_time"])
    pivot_candle = candles.loc[
        pd.to_datetime(candles["timestamp"], utc=True).eq(pivot_time)
    ].iloc[-1]
    return DailyPivotPoint(
        label=label,
        pivot_type=str(row["type"]),
        price=float(row["price"]),
        zone_lower=float(pivot_candle["low"]),
        zone_upper=float(pivot_candle["high"]),
        zone_definition="pivot_candle_high_low",
        pivot_time=pivot_time.to_pydatetime(),
        confirmed_at=pd.Timestamp(row["confirmed_time"]).to_pydatetime(),
    )


def _first_opposite_pair(pivots: pd.DataFrame) -> tuple[pd.Series, pd.Series] | None:
    if pivots.empty:
        return None
    if "segment_id" in pivots.columns:
        for segment_id in reversed(pivots["segment_id"].drop_duplicates().tolist()):
            pair = _first_opposite_pair(
                pivots.loc[pivots["segment_id"].eq(segment_id)].drop(
                    columns="segment_id"
                )
            )
            if pair is not None:
                return pair
        return None
    ordered = pivots.sort_values(
        ["pivot_time", "confirmed_time", "type"],
        kind="stable",
    ).reset_index(drop=True)
    latest = ordered.iloc[-1]
    prior = ordered.loc[
        ordered["pivot_time"].lt(latest["pivot_time"])
        & ordered["type"].ne(latest["type"])
    ]
    if prior.empty:
        return None
    return prior.iloc[-1], latest


def _confirmed_pivots(
    candles: pd.DataFrame,
    pivot_window: int,
    duration: timedelta,
) -> pd.DataFrame:
    timestamps = pd.to_datetime(candles["timestamp"], utc=True)
    segments = timestamps.diff().gt(pd.Timedelta(duration)).cumsum()
    parts: list[pd.DataFrame] = []
    for segment_id, indexes in segments.groupby(segments).groups.items():
        segment = candles.loc[list(indexes)].reset_index(drop=True)
        _, pivots = add_pivots(segment, pivot_window, duration)
        if not pivots.empty:
            parts.append(pivots.assign(segment_id=int(segment_id)))
    if not parts:
        return pd.DataFrame(columns=[*PIVOT_COLUMNS, "segment_id"])
    result = pd.concat(parts, ignore_index=True)
    result["pivot_time"] = pd.to_datetime(result["pivot_time"], utc=True)
    result["confirmed_time"] = pd.to_datetime(result["confirmed_time"], utc=True)
    return result


def _fibonacci_payload(
    pivots: pd.DataFrame,
    include_optional: bool,
) -> FibonacciPayload:
    pair = _first_opposite_pair(pivots)
    if pair is None:
        return FibonacciPayload(
            status="unavailable",
            direction=None,
            source_range_label=None,
            first_anchor=None,
            second_anchor=None,
            levels=[],
            includes_optional_levels=include_optional,
        )

    first, second = pair
    first_anchor = _anchor(first)
    second_anchor = _anchor(second)
    if first_anchor.pivot_type == second_anchor.pivot_type:
        return FibonacciPayload(
            status="unavailable",
            direction=None,
            source_range_label=None,
            first_anchor=None,
            second_anchor=None,
            levels=[],
            includes_optional_levels=include_optional,
        )

    direction = "up" if first_anchor.pivot_type == "low" else "down"
    low_price = min(first_anchor.price, second_anchor.price)
    high_price = max(first_anchor.price, second_anchor.price)
    ratios = list(DEFAULT_FIBONACCI_RATIOS)
    if include_optional:
        ratios = sorted((*ratios, *OPTIONAL_FIBONACCI_RATIOS))
    levels = [
        FibonacciLevel(
            ratio=ratio,
            label=f"Fib {ratio:.3f}",
            price=(
                high_price - (high_price - low_price) * ratio
                if direction == "up"
                else low_price + (high_price - low_price) * ratio
            ),
        )
        for ratio in ratios
    ]
    start = pd.Timestamp(first_anchor.pivot_time)
    end = pd.Timestamp(second_anchor.pivot_time)
    range_label = (
        f"Confirmed {first_anchor.pivot_type} {start.isoformat()} to "
        f"{second_anchor.pivot_type} {end.isoformat()}"
    )
    return FibonacciPayload(
        status="available",
        direction=direction,
        source_range_label=range_label,
        first_anchor=first_anchor,
        second_anchor=second_anchor,
        levels=levels,
        includes_optional_levels=include_optional,
    )


def _reference_level(
    *,
    level_id: str,
    level_type: str,
    label: str,
    price: float,
    source_start: pd.Timestamp,
    source_end: pd.Timestamp,
    range_label: str,
    source_complete: bool,
    known_at: pd.Timestamp,
) -> ReferenceLevel:
    return ReferenceLevel(
        level_id=level_id,
        level_type=level_type,
        label=label,
        price=float(price),
        source_timeframe="1h",
        source_range_start=source_start.to_pydatetime(),
        source_range_end=source_end.to_pydatetime(),
        source_range_label=range_label,
        source_complete=source_complete,
        known_at=known_at.to_pydatetime(),
    )


def _previous_period_levels(
    candles: pd.DataFrame,
    as_of: pd.Timestamp,
    kind: str,
) -> list[ReferenceLevel]:
    timestamps = pd.to_datetime(candles["timestamp"], utc=True)
    if kind == "week":
        current_start = as_of.normalize() - pd.Timedelta(days=as_of.day_of_week)
        source_start = current_start - pd.Timedelta(days=7)
        source_end = current_start
        expected_count = 7 * 24
        title = "Previous UTC Week"
        id_prefix = "previous_week"
    else:
        current_start = as_of.normalize().replace(day=1)
        source_start = current_start - pd.offsets.MonthBegin(1)
        source_end = current_start
        expected_count = int((source_end - source_start) / pd.Timedelta(hours=1))
        title = "Previous UTC Month"
        id_prefix = "previous_month"

    period = candles.loc[timestamps.ge(source_start) & timestamps.lt(source_end)].copy()
    if period.empty:
        return []
    period = period.sort_values("timestamp").reset_index(drop=True)
    expected = pd.date_range(source_start, source_end, freq="h", inclusive="left")
    actual = pd.DatetimeIndex(pd.to_datetime(period["timestamp"], utc=True))
    complete = len(period) == expected_count and actual.equals(expected)
    last_day = (source_end - pd.Timedelta(nanoseconds=1)).strftime("%Y-%m-%d")
    range_label = (
        f"{title} {source_start.strftime('%Y-%m-%d')} through {last_day} UTC; "
        f"{len(period)}/{expected_count} expected 1h candles"
    )
    known_at = source_end
    specs = (
        ("high", "High", float(period["high"].max())),
        ("low", "Low", float(period["low"].min())),
        ("close", "Close", float(period.iloc[-1]["close"])),
    )
    return [
        _reference_level(
            level_id=f"{id_prefix}_{field}",
            level_type=id_prefix,
            label=f"{title} {name}",
            price=value,
            source_start=source_start,
            source_end=source_end,
            range_label=range_label,
            source_complete=complete,
            known_at=known_at,
        )
        for field, name, value in specs
    ]


def build_key_levels(
    symbol: str,
    as_of: date | str | pd.Timestamp | None = None,
    *,
    include_optional_fibonacci: bool = False,
    settings: Settings | None = None,
) -> KeyLevelsPayload:
    settings = settings or get_settings()
    candles, effective_as_of, _ = load_analysis_candles(
        symbol,
        "1h",
        as_of,
        settings,
    )
    duration = timeframe_to_timedelta("1h")
    all_pivots = _confirmed_pivots(candles, settings.pivot_window, duration)
    if not all_pivots.empty:
        all_pivots = all_pivots.loc[
            all_pivots["confirmed_time"].le(effective_as_of)
        ].copy()

    pivot_order = all_pivots.assign(
        _type_order=all_pivots["type"].map({"high": 0, "low": 1})
    ).sort_values(
        ["confirmed_time", "pivot_time", "_type_order"],
        kind="stable",
    )
    current_day_start = (effective_as_of - pd.Timedelta(nanoseconds=1)).floor("D")
    current_day_end = current_day_start + pd.Timedelta(days=1)
    daily = pivot_order.loc[
        pivot_order["confirmed_time"].ge(current_day_start)
        & pivot_order["confirmed_time"].lt(current_day_end)
        & pivot_order["confirmed_time"].le(effective_as_of)
    ].reset_index(drop=True)
    daily_points: list[DailyPivotPoint] = []
    if not daily.empty:
        first = daily.iloc[0]
        daily_points.append(_pivot_point(first, "P1", candles))
        opposite = daily.loc[
            (daily.index > 0) & daily["type"].ne(first["type"])
        ]
        if not opposite.empty:
            daily_points.append(_pivot_point(opposite.iloc[0], "P2", candles))
    if len(daily_points) == 2:
        pivot_status = "complete"
    elif daily_points:
        pivot_status = "partial"
    else:
        pivot_status = "no_pivots"

    reference_levels = _previous_period_levels(candles, effective_as_of, "week")
    reference_levels.extend(
        _previous_period_levels(candles, effective_as_of, "month")
    )
    if not all_pivots.empty:
        for pivot_type, title in (("high", "Confirmed Swing High"), ("low", "Confirmed Swing Low")):
            typed = all_pivots.loc[all_pivots["type"].eq(pivot_type)]
            if typed.empty:
                continue
            pivot = typed.sort_values(
                ["confirmed_time", "pivot_time"],
                kind="stable",
            ).iloc[-1]
            pivot_time = pd.Timestamp(pivot["pivot_time"])
            confirmed_at = pd.Timestamp(pivot["confirmed_time"])
            reference_levels.append(
                _reference_level(
                    level_id=f"swing_{pivot_type}",
                    level_type="confirmed_swing",
                    label=title,
                    price=float(pivot["price"]),
                    source_start=pivot_time,
                    source_end=confirmed_at,
                    range_label=(
                        f"{title} pivot at {pivot_time.isoformat()}, "
                        f"confirmed at {confirmed_at.isoformat()} UTC"
                    ),
                    source_complete=True,
                    known_at=confirmed_at,
                )
            )

    return KeyLevelsPayload(
        symbol=symbol,
        as_of=effective_as_of.to_pydatetime(),
        dataset_version=dataset_version(settings),
        utc_day=current_day_start.date(),
        daily_pivot_status=pivot_status,
        daily_pivots=daily_points,
        reference_levels=reference_levels,
        fibonacci=_fibonacci_payload(pivot_order, include_optional_fibonacci),
    )
