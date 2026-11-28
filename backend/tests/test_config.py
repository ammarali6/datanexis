from app.core.config import get_settings


def test_settings_load() -> None:
    settings = get_settings()

    assert settings.exchange == "binance"
    assert settings.backfill_start == "2021-01-01"
    assert settings.timeframes == ["15m", "1h", "4h", "1d"]


def test_settings_include_supported_symbols() -> None:
    settings = get_settings()

    assert "BTC/USDT" in settings.symbols
    assert "ETH/USDT" in settings.symbols


def test_data_paths_exist() -> None:
    settings = get_settings()

    assert settings.paths.raw.is_dir()
    assert settings.paths.cleaned.is_dir()
    assert settings.paths.derived.is_dir()
