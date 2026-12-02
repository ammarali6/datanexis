import sys
from datetime import datetime, timezone
from html import escape
from pathlib import Path
from typing import Any

import ccxt
import pandas as pd
import plotly.graph_objects as go
import streamlit as st


PROJECT_ROOT = Path(__file__).resolve().parents[1]
BACKEND_ROOT = PROJECT_ROOT / "backend"
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.config import get_settings
from app.core.logging import get_logger
from app.schemas.evidence import EvidencePayload
from app.services.evidence_service import build_evidence, load_closed_features
from app.services.ingestion.update import update_market_data
from app.services.narration.explainer import explain_evidence
from chart_component import render_interactive_chart


logger = get_logger(__name__)


@st.cache_data
def _cached_evidence(
    symbol: str,
    timeframe: str,
    as_of: str | None,
) -> EvidencePayload:
    return build_evidence(symbol, timeframe, as_of)


@st.cache_data
def _cached_features(
    symbol: str,
    timeframe: str,
    as_of: str | None,
    limit: int,
) -> pd.DataFrame:
    frame, _ = load_closed_features(symbol, timeframe, as_of)
    return frame.tail(limit)


def _fmt(value: Any, decimals: int) -> str:
    if value is None or pd.isna(value):
        return "—"
    return f"{float(value):,.{decimals}f}"


def _add_zone_shapes(
    figure: go.Figure,
    zones: list[Any],
    first_time: pd.Timestamp,
    last_time: pd.Timestamp,
) -> None:
    colors = {
        "support": "rgba(46, 160, 67, 0.18)",
        "resistance": "rgba(220, 53, 69, 0.18)",
        "contested": "rgba(128, 128, 128, 0.20)",
    }
    for zone in zones:
        figure.add_shape(
            type="rect",
            x0=first_time,
            x1=last_time,
            y0=zone.lower,
            y1=zone.upper,
            fillcolor=colors[zone.type],
            line={"width": 0},
            layer="below",
        )


def _build_chart(
    frame: pd.DataFrame,
    evidence: EvidencePayload,
) -> go.Figure:
    figure = go.Figure()
    figure.add_trace(
        go.Candlestick(
            x=frame["timestamp"],
            open=frame["open"],
            high=frame["high"],
            low=frame["low"],
            close=frame["close"],
            name="Candles",
        )
    )
    figure.add_trace(
        go.Scatter(x=frame["timestamp"], y=frame["ema_20"], name="EMA 20")
    )
    figure.add_trace(
        go.Scatter(x=frame["timestamp"], y=frame["ema_50"], name="EMA 50")
    )
    figure.add_trace(
        go.Scatter(
            x=frame["timestamp"],
            y=frame["bollinger_lower"],
            line={"width": 0},
            name="Bollinger lower",
            showlegend=False,
        )
    )
    figure.add_trace(
        go.Scatter(
            x=frame["timestamp"],
            y=frame["bollinger_upper"],
            fill="tonexty",
            fillcolor="rgba(100, 149, 237, 0.12)",
            line={"width": 0},
            name="Bollinger band",
        )
    )

    pivot_highs = frame["last_pivot_high_time"]
    new_high = pivot_highs.notna() & pivot_highs.ne(pivot_highs.shift())
    figure.add_trace(
        go.Scatter(
            x=frame.loc[new_high, "last_pivot_high_time"],
            y=frame.loc[new_high, "last_pivot_high_price"],
            mode="markers",
            marker={"symbol": "triangle-down", "color": "#d62728"},
            name="Confirmed pivot high",
        )
    )
    pivot_lows = frame["last_pivot_low_time"]
    new_low = pivot_lows.notna() & pivot_lows.ne(pivot_lows.shift())
    figure.add_trace(
        go.Scatter(
            x=frame.loc[new_low, "last_pivot_low_time"],
            y=frame.loc[new_low, "last_pivot_low_price"],
            mode="markers",
            marker={"symbol": "triangle-up", "color": "#2ca02c"},
            name="Confirmed pivot low",
        )
    )
    _add_zone_shapes(
        figure,
        evidence.zones,
        pd.Timestamp(frame["timestamp"].iloc[0]),
        pd.Timestamp(frame["timestamp"].iloc[-1]),
    )
    figure.update_layout(
        xaxis_rangeslider_visible=False,
        xaxis_title="UTC candle open time",
        yaxis_title="Price",
        legend={"orientation": "h"},
        margin={"l": 10, "r": 10, "t": 30, "b": 10},
    )
    return figure


def _interactive_chart_data(
    frame: pd.DataFrame,
    timeframe: str,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    candles = frame[
        [
            "timestamp",
            "open",
            "high",
            "low",
            "close",
            "volume",
            "ema_20",
            "ema_50",
            "bollinger_upper",
            "bollinger_middle",
            "bollinger_lower",
            "rsi_14",
        ]
    ].to_dict(orient="records")

    zones: list[dict[str, Any]] = []
    latest = frame.iloc[-1]
    for zone_type in ("support", "resistance", "contested"):
        lower = latest.get(f"nearest_{zone_type}_lower")
        upper = latest.get(f"nearest_{zone_type}_upper")
        touch_count = latest.get(f"nearest_{zone_type}_touch_count")
        first_time = latest.get(f"nearest_{zone_type}_first_pivot_time")
        if any(pd.isna(value) for value in (lower, upper, touch_count, first_time)):
            continue
        zones.append(
            {
                "lower": float(lower),
                "upper": float(upper),
                "type": zone_type,
                "first_time": first_time,
                "touch_count": int(touch_count),
            }
        )

    duration = {
        "5m": pd.Timedelta(minutes=5),
        "15m": pd.Timedelta(minutes=15),
        "1h": pd.Timedelta(hours=1),
        "4h": pd.Timedelta(hours=4),
        "1d": pd.Timedelta(days=1),
    }[timeframe]
    pivots: list[dict[str, Any]] = []
    for pivot_type, time_column, price_column in (
        ("high", "last_pivot_high_time", "last_pivot_high_price"),
        ("low", "last_pivot_low_time", "last_pivot_low_price"),
    ):
        times = frame[time_column]
        new_pivot = times.notna() & times.ne(times.shift())
        for index in frame.index[new_pivot]:
            row = frame.loc[index]
            pivot_time = row[time_column]
            confirmed_time = pd.Timestamp(row["timestamp"]) + duration
            pivots.append(
                {
                    "type": pivot_type,
                    "pivot_time": pivot_time,
                    "confirmed_time": confirmed_time,
                    "price": float(row[price_column]),
                }
            )
    return candles, zones, pivots


def _render_dashboard() -> None:
    settings = get_settings()
    st.set_page_config(page_title="Datanexis", layout="wide")
    st.title("Datanexis")
    st.caption("AI-assisted technical analysis dashboard")

    with st.sidebar:
        symbol = st.selectbox("Symbol", settings.symbols)
        default_timeframe_index = (
            settings.timeframes.index(settings.primary_timeframe)
            if settings.primary_timeframe in settings.timeframes
            else 0
        )
        timeframe = st.selectbox(
            "Timeframe",
            settings.timeframes,
            index=default_timeframe_index,
        )
        candle_limit = st.slider(
            "Candles to show",
            min_value=settings.dashboard_min_candles,
            max_value=settings.dashboard_max_candles,
            value=settings.dashboard_default_candles,
        )
        chart_engine = st.radio(
            "Chart engine",
            ("Interactive", "Classic (Plotly)"),
            index=0,
        )
        replay_enabled = st.checkbox("Replay at a specific time")
        if replay_enabled:
            st.session_state["datanexis_live_updates"] = False
        live_updates = st.checkbox(
            "Live updates",
            key="datanexis_live_updates",
            disabled=replay_enabled,
        )
        selected_time = None
        if replay_enabled:
            selected_time = st.datetime_input(
                "As of (UTC)",
                value=datetime.now(timezone.utc).replace(tzinfo=None),
                help="Naive times entered here are interpreted as UTC.",
            ).replace(tzinfo=timezone.utc)
        update_requested = st.button(
            "Update selected data",
            disabled=replay_enabled,
            help=(
                "Fetch closed candles from the pinned exchange, then rebuild "
                "this symbol/timeframe."
            ),
        )

    as_of_arg = None if selected_time is None else selected_time.isoformat()
    if "datanexis_update_notice" in st.session_state:
        st.success(st.session_state.pop("datanexis_update_notice"))
    if update_requested:
        try:
            with st.spinner(f"Updating {symbol} {timeframe} from closed candles..."):
                update_summary = update_market_data(
                    symbol,
                    timeframe,
                    settings=settings,
                )
        except (ValueError, RuntimeError, OSError, ccxt.BaseError) as exc:
            logger.exception(
                "Selected data update failed for %s %s",
                symbol,
                timeframe,
            )
            st.error(f"Data update failed: {exc}")
            st.stop()
        if update_summary.rows_fetched or update_summary.rebuilt:
            _cached_evidence.clear()
            _cached_features.clear()
            action = (
                f"Added {update_summary.rows_fetched} closed candles and rebuilt"
                if update_summary.rows_fetched
                else "Rebuilt features from existing raw data"
            )
            st.session_state["datanexis_update_notice"] = (
                f"{action} for {symbol} {timeframe}: "
                f"{update_summary.rows_with_features} feature rows. "
                f"Dataset version: {update_summary.dataset_version}."
            )
            st.rerun()
        st.info(
            f"No new closed candles were available for {symbol} {timeframe}. "
            f"Dataset version: {update_summary.dataset_version}."
        )

    try:
        evidence = _cached_evidence(symbol, timeframe, as_of_arg)
        frame = _cached_features(symbol, timeframe, as_of_arg, candle_limit)
    except FileNotFoundError as exc:
        st.error(str(exc))
        st.stop()
    except ValueError as exc:
        st.error(str(exc))
        st.stop()

    if chart_engine == "Interactive":
        candles, chart_zones, pivots = _interactive_chart_data(frame, timeframe)
        render_interactive_chart(
            candles=candles,
            zones=chart_zones,
            pivots=pivots,
            symbol=symbol,
            timeframe=timeframe,
            live=live_updates and not replay_enabled,
            height=690,
            as_of=selected_time if replay_enabled else None,
        )
        st.caption(
            "The live candle is for display only. Evidence panels use closed candles only."
        )
    else:
        st.plotly_chart(
            _build_chart(frame, evidence),
            width="stretch",
        )

    explanation = explain_evidence(evidence)
    st.subheader("Plain-language explanation")
    for section in explanation.sections:
        st.markdown(f"**{section.title}.** {section.text}")
    with st.expander("Indicator and evidence glossary"):
        for term, description in explanation.glossary.items():
            st.markdown(f"**{term}.** {description}")

    decimals = settings.dashboard_decimal_places
    latest = evidence.latest_candle
    indicators = evidence.indicators
    indicator_columns = st.columns(5)
    for column, label, value in zip(
        indicator_columns,
        ("Close", "EMA 20", "EMA 50", "RSI 14", "ATR 14"),
        (
            latest.close,
            indicators.ema_20,
            indicators.ema_50,
            indicators.rsi_14,
            indicators.atr_14,
        ),
    ):
        column.metric(label, _fmt(value, decimals))

    st.subheader("Market structure")
    structure_columns = st.columns(4)
    structure_columns[0].metric("Trend state", evidence.structure.trend_state)
    structure_columns[1].metric(
        "Latest high structure",
        evidence.structure.last_high_structure or "—",
    )
    structure_columns[2].metric(
        "Latest low structure",
        evidence.structure.last_low_structure or "—",
    )
    structure_columns[3].metric(
        "Break of structure",
        (
            "Bullish"
            if evidence.structure.bullish_bos
            else "Bearish"
            if evidence.structure.bearish_bos
            else "None"
        ),
    )

    st.subheader("Previous-week levels")
    level_columns = st.columns(3)
    for column, label, value in zip(
        level_columns,
        ("High", "Low", "Close"),
        (
            evidence.levels.previous_week_high,
            evidence.levels.previous_week_low,
            evidence.levels.previous_week_close,
        ),
    ):
        column.metric(label, _fmt(value, decimals))
    distance_columns = st.columns(3)
    for column, label, value in zip(
        distance_columns,
        ("Close to high (ATR)", "Close to low (ATR)", "Close to close (ATR)"),
        (
            evidence.levels.close_to_previous_week_high_atr,
            evidence.levels.close_to_previous_week_low_atr,
            evidence.levels.close_to_previous_week_close_atr,
        ),
    ):
        column.metric(label, _fmt(value, decimals))

    st.subheader("Zones")
    latest_row = frame.iloc[-1]
    distance_columns = st.columns(2)
    zone_distances = (
        (
            "Nearest support distance (ATR)",
            "nearest_support_upper",
            "nearest_support_distance_atr",
        ),
        (
            "Nearest resistance distance (ATR)",
            "nearest_resistance_lower",
            "nearest_resistance_distance_atr",
        ),
    )
    for column, (label, level_column, distance_column) in zip(
        distance_columns, zone_distances
    ):
        has_zone = (
            level_column in latest_row.index
            and pd.notna(latest_row[level_column])
            and distance_column in latest_row.index
            and pd.notna(latest_row[distance_column])
        )
        value = _fmt(latest_row[distance_column], decimals) if has_zone else "no zone nearby"
        column.metric(label, value)
    if evidence.zones:
        st.dataframe(
            pd.DataFrame([zone.model_dump() for zone in evidence.zones]),
            hide_index=True,
            width="stretch",
        )
    else:
        st.info("No zones are available at this time.")

    st.subheader("Fair value gaps")
    fvg_columns = st.columns(2)
    for column, direction in zip(fvg_columns, ("bullish", "bearish")):
        fvg = evidence.imbalance[direction]
        if fvg.status is None:
            column.write(f"{direction.title()}: none available")
        else:
            column.write(
                f"{direction.title()}: {fvg.status}; "
                f"{_fmt(fvg.lower, decimals)} to {_fmt(fvg.upper, decimals)}"
            )

    st.subheader("Historical analogs")
    analogs = evidence.analogs
    if analogs.status == "not_available":
        st.info(
            "Historical analogs are available on "
            f"{settings.primary_timeframe} only."
        )
    else:
        st.write(
            f"{analogs.n} independent analogs "
            f"(at least {settings.analog_min_spacing_candles} candles apart)"
        )
    if analogs.status == "insufficient_evidence":
        st.info("insufficient evidence")
    elif analogs.status == "ok":
        st.metric("Up outcome share", f"{_fmt(100 * analogs.up_share, decimals)}%")
        st.write(
            "95% Wilson interval: "
            f"{_fmt(100 * analogs.ci_low, decimals)}% to "
            f"{_fmt(100 * analogs.ci_high, decimals)}%"
        )
    if analogs.status != "not_available":
        if analogs.nearest_analog_timestamps:
            st.dataframe(
                pd.DataFrame(
                    {"Timestamp (UTC)": analogs.nearest_analog_timestamps}
                ),
                hide_index=True,
                width="stretch",
            )
        else:
            st.info("No analog dates are available.")

    if evidence.data_quality.is_warmup:
        st.warning("The selected candle is marked as a warm-up row.")
    if evidence.data_quality.gap_in_lookback:
        st.warning("A data gap exists inside the configured lookback.")

    footer = (
        f"Source: {escape(evidence.source)} | "
        f"As of (UTC): {escape(evidence.as_of.isoformat())} | "
        f"Dataset version: {escape(evidence.dataset_version)}<br>"
        f"{escape(evidence.disclaimer)}"
    )
    st.markdown(
        """
        <style>
        .main .block-container { padding-bottom: 5rem; }
        .datanexis-footer {
            position: fixed; bottom: 0; left: 0; right: 0; z-index: 100;
            padding: 0.65rem 1rem; background: #111827; color: #f9fafb;
            border-top: 1px solid #374151; font-size: 0.82rem;
        }
        </style>
        """,
        unsafe_allow_html=True,
    )
    st.markdown(
        f'<div class="datanexis-footer">{footer}</div>',
        unsafe_allow_html=True,
    )


_render_dashboard()
