from functools import lru_cache
import os
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel
from dotenv import load_dotenv


PROJECT_ROOT = Path(__file__).resolve().parents[3]
SETTINGS_FILE = PROJECT_ROOT / "config" / "settings.yaml"
load_dotenv(PROJECT_ROOT / "backend" / ".env", override=False)


class PathSettings(BaseModel):
    raw: Path
    cleaned: Path
    derived: Path
    models: Path


class IndicatorPeriods(BaseModel):
    ema_fast: int
    ema_slow: int
    rsi: int
    atr: int
    bollinger_period: int
    bollinger_std: float


class Settings(BaseModel):
    supabase_url: str | None = None
    project_root: Path
    exchange: str
    exchange_fallbacks: list[str]
    backfill_start: str
    symbols: list[str]
    timeframes: list[str]
    timeframe_start_dates: dict[str, str]
    paths: PathSettings
    indicator_periods: IndicatorPeriods
    pivot_window: int
    zone_atr_multiplier: float
    zone_boundary_atr_multiplier: float
    zone_min_touches: int
    zone_expiry_candles: int
    warmup_candles: int
    gap_lookback_candles: int
    fvg_candles: int
    fvg_min_atr: float
    equal_level_atr: float
    equal_level_min_pivots: int
    primary_timeframe: str
    label_horizon_candles: int
    train_end: str
    val_end: str
    test_start: str
    test_end: str
    analog_k: int
    analog_min_samples: int
    analog_recent_exclusion_candles: int
    analog_candidate_multiplier: int
    analog_min_spacing_candles: int
    fractal_window_candles: int
    fractal_horizon_candles: int
    zone_distance_cap_atr: float
    analog_scaler_path: Path
    ml_log_return_periods: list[int]
    ml_volume_ratio_period: int
    wilson_z: float
    random_seed: int
    evidence_schema_version: str
    api_min_rows: int
    api_default_rows: int
    api_max_rows: int
    dashboard_min_candles: int
    dashboard_max_candles: int
    dashboard_default_candles: int
    dashboard_nearest_analog_count: int
    dashboard_decimal_places: int


@lru_cache
def get_settings() -> Settings:
    with SETTINGS_FILE.open(encoding="utf-8") as settings_file:
        settings_data: dict[str, Any] = yaml.safe_load(settings_file)

    for name, configured_path in settings_data["paths"].items():
        path = Path(configured_path)
        settings_data["paths"][name] = (
            path if path.is_absolute() else (PROJECT_ROOT / path).resolve()
        )

    scaler_path = Path(settings_data["analog_scaler_path"])
    settings_data["analog_scaler_path"] = (
        scaler_path
        if scaler_path.is_absolute()
        else (PROJECT_ROOT / scaler_path).resolve()
    )
    settings_data["project_root"] = PROJECT_ROOT
    settings_data["supabase_url"] = os.environ.get("SUPABASE_URL")
    return Settings.model_validate(settings_data)
