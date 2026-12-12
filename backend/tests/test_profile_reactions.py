import numpy as np
import pandas as pd
from fastapi.testclient import TestClient

from app.core.config import get_settings
from app.main import create_app
from app.schemas.levels import ProfileReactionScore, ProfileReactionsPayload
import app.api.routes as routes
import app.services.profile_reactions as reactions


def _hourly_rows(start: str, end: str) -> pd.DataFrame:
    timestamps = pd.date_range(start, end, freq="h", inclusive="left")
    return pd.DataFrame(
        {
            "timestamp": timestamps,
            "open": 100.0,
            "high": 100.2,
            "low": 99.8,
            "close": 100.0,
            "volume": 10.0,
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "source": "synthetic",
        }
    )


def _outcome_frame(*, high=100.2, low=99.8, close=100.0) -> pd.DataFrame:
    return pd.DataFrame(
        {
            "timestamp": pd.date_range("2024-01-01T00:00:00Z", periods=25, freq="h"),
            "open": 100.0,
            "high": high,
            "low": low,
            "close": close,
            "volume": 10.0,
            "symbol": "BTC/USDT",
            "timeframe": "1h",
            "source": "synthetic",
        }
    )


def test_reaction_outcome_uses_closed_bars_after_first_touch():
    frame = _outcome_frame()
    frame.loc[1, ["high", "close"]] = [101.1, 100.7]
    assert reactions._reaction_outcome(frame, 0, 1, 100.0, 2.0) == "positive"

    frame = _outcome_frame()
    frame.loc[1, ["low", "close"]] = [99.6, 99.4]
    assert reactions._reaction_outcome(frame, 0, 1, 100.0, 2.0) == "negative"


def test_same_bar_target_and_close_through_is_unresolved():
    frame = _outcome_frame()
    frame.loc[1, ["high", "close"]] = [101.1, 99.4]
    assert reactions._reaction_outcome(frame, 0, 1, 100.0, 2.0) == "unresolved"


def test_reaction_timeout_is_unresolved():
    frame = _outcome_frame()
    assert reactions._reaction_outcome(frame, 0, 1, 100.0, 2.0) == "unresolved"


def test_atr_warmup_restarts_after_hourly_gap():
    frame = _hourly_rows("2024-01-01T00:00:00Z", "2024-01-02T08:00:00Z")
    frame = frame.drop(index=15).reset_index(drop=True)
    atr_before = reactions._atr_before_each_bar(frame, 14)
    assert np.isfinite(atr_before[14])
    assert np.isnan(atr_before[28])
    assert np.isfinite(atr_before[29])


def test_first_touch_records_the_approach_side():
    frame = _outcome_frame()
    frame.loc[0, ["low", "high", "close"]] = [100.4, 101.0, 100.6]
    frame.loc[1, ["low", "high", "close"]] = [99.8, 100.5, 100.1]
    assert reactions._first_touch_side(frame, 0, 100.0, 102.0) == (1, 1)

    frame.loc[0, ["low", "high", "close"]] = [98.8, 99.6, 99.4]
    frame.loc[1, ["low", "high", "close"]] = [99.5, 100.2, 100.1]
    assert reactions._first_touch_side(frame, 0, 100.0, 98.0) == (1, -1)


def test_profile_reactions_respect_as_of_and_keep_small_samples_unscored(monkeypatch):
    settings = reactions.get_settings()
    as_of = pd.Timestamp("2024-02-20T07:00:00Z")
    profile_frame = pd.DataFrame(
        {
            "timestamp": pd.date_range(
                "2024-01-01T00:00:00Z", "2024-02-22T00:00:00Z", freq="4h", inclusive="left"
            ),
            "open": 100.0,
            "high": 100.2,
            "low": 99.8,
            "close": 100.0,
            "volume": 10.0,
            "symbol": "BTC/USDT",
            "timeframe": "4h",
            "source": "synthetic",
        }
    )
    hourly_frame = _hourly_rows("2024-01-01T00:00:00Z", "2024-02-22T00:00:00Z")
    original_frames = {"4h": profile_frame, "1h": hourly_frame}
    monkeypatch.setattr(
        reactions,
        "profile_reference_prices",
        lambda candles, **kwargs: {"POC": 100.0, "VAH": 101.0, "VAL": 99.0},
    )
    monkeypatch.setattr(reactions, "dataset_version", lambda _settings: "synthetic")

    def install_loader(frames):
        def fake_loader(symbol, timeframe, requested_as_of, _settings):
            assert symbol == "BTC/USDT"
            requested = pd.Timestamp(requested_as_of)
            frame = frames[timeframe].copy()
            duration = pd.Timedelta(hours=1 if timeframe == "1h" else 4)
            closed = frame.loc[
                pd.to_datetime(frame["timestamp"], utc=True) + duration <= requested
            ].reset_index(drop=True)
            effective = pd.Timestamp(closed.iloc[-1]["timestamp"]) + duration
            return closed, effective, requested

        monkeypatch.setattr(reactions, "load_analysis_candles", fake_loader)

    install_loader(original_frames)
    first = reactions.build_profile_reactions(
        "BTC/USDT", "4h", as_of, lookback_days=7, settings=settings
    )

    future_frames = {
        "4h": pd.concat(
            [
                profile_frame,
                pd.DataFrame(
                    {
                        "timestamp": [pd.Timestamp("2024-02-22T00:00:00Z")],
                        "open": [100.0],
                        "high": [500.0],
                        "low": [1.0],
                        "close": [200.0],
                        "volume": [999999.0],
                        "symbol": ["BTC/USDT"],
                        "timeframe": ["4h"],
                        "source": ["future-sentinel"],
                    }
                ),
            ],
            ignore_index=True,
        ),
        "1h": pd.concat(
            [
                hourly_frame,
                pd.DataFrame(
                    {
                        "timestamp": [pd.Timestamp("2024-02-22T00:00:00Z")],
                        "open": [100.0],
                        "high": [500.0],
                        "low": [1.0],
                        "close": [200.0],
                        "volume": [999999.0],
                        "symbol": ["BTC/USDT"],
                        "timeframe": ["1h"],
                        "source": ["future-sentinel"],
                    }
                ),
            ],
            ignore_index=True,
        ),
    }
    install_loader(future_frames)
    second = reactions.build_profile_reactions(
        "BTC/USDT", "4h", as_of, lookback_days=7, settings=settings
    )

    assert first.model_dump(mode="json") == second.model_dump(mode="json")
    assert first.as_of == pd.Timestamp("2024-02-20T04:00:00Z").to_pydatetime()
    assert first.candidate_snapshot_count > 0
    assert first.eligible_snapshot_count == first.candidate_snapshot_count
    assert first.excluded_incomplete_profile_count == 0
    assert first.excluded_incomplete_outcome_count == 0
    assert all(score.status == "insufficient_evidence" for score in first.scores)
    assert all(score.positive_rate is None for score in first.scores)
    assert all(score.sample_count == 0 for score in first.scores)


def test_profile_reaction_route_returns_the_typed_response(monkeypatch):
    settings = get_settings()
    as_of = pd.Timestamp("2024-02-20T04:00:00Z").to_pydatetime()
    payload = ProfileReactionsPayload(
        symbol="BTC/USDT",
        timeframe="4h",
        as_of=as_of,
        dataset_version="synthetic",
        lookback_days=30,
        snapshot_interval_days=2,
        first_snapshot_at=as_of,
        last_snapshot_at=as_of,
        candidate_snapshot_count=1,
        eligible_snapshot_count=1,
        excluded_incomplete_profile_count=0,
        excluded_incomplete_outcome_count=0,
        scores=[
            ProfileReactionScore(
                label=label,
                eligible_snapshot_count=1,
                no_touch_count=1,
                touch_count=0,
                sample_count=0,
                positive_count=0,
                negative_count=0,
                unresolved_count=0,
                positive_rate=None,
                ci_low=None,
                ci_high=None,
                status="insufficient_evidence",
            )
            for label in ("POC", "VAH", "VAL")
        ],
        status="insufficient_evidence",
    )
    monkeypatch.setattr(
        routes,
        "build_profile_reactions",
        lambda symbol, timeframe, t, **kwargs: payload,
    )
    client = TestClient(create_app(settings))

    response = client.get(
        "/levels/profile/reactions",
        params={"symbol": "BTC/USDT", "timeframe": "4h", "t": as_of.isoformat()},
    )

    assert response.status_code == 200
    assert response.json()["status"] == "insufficient_evidence"
    assert [item["label"] for item in response.json()["scores"]] == ["POC", "VAH", "VAL"]
