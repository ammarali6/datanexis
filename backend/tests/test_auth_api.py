from fastapi.testclient import TestClient

from app.main import create_app


def test_local_fastapi_account_routes_are_retired(synthetic_market):
    settings, *_ = synthetic_market
    client = TestClient(create_app(settings))

    for path, method in (
        ("/auth/bootstrap", "post"),
        ("/auth/login", "post"),
        ("/auth/refresh", "post"),
        ("/auth/logout", "post"),
        ("/auth/me", "get"),
        ("/auth/admin/users", "post"),
        ("/account/export", "get"),
        ("/account/data/drawings", "get"),
    ):
        response = client.post(path, json={}) if method == "post" else client.get(path)
        assert response.status_code == 404, path


def test_protected_research_routes_require_supabase_bearer_token(synthetic_market):
    settings, *_ = synthetic_market
    client = TestClient(create_app(settings))

    for path in (
        "/explain?symbol=BTC%2FUSDT&timeframe=1h",
        "/model/predict?symbol=BTC%2FUSDT&timeframe=1h&family=gru_ensemble",
        "/model/validation?symbol=BTC%2FUSDT",
    ):
        response = client.get(path)
        assert response.status_code == 401, path
        assert response.headers.get("www-authenticate") == "Bearer"

    response = client.get("/candles?symbol=BTC%2FUSDT&timeframe=1h&limit=24")
    assert response.status_code == 200
