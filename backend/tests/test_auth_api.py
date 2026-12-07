import pytest
from fastapi.testclient import TestClient

from app.main import create_app
from app.models import Base


BOOTSTRAP_TOKEN = "test-bootstrap-token-with-at-least-thirty-two-characters"
ADMIN_CREDENTIALS = {
    "username": "admin_user",
    "password": "admin-password-that-is-long-enough",
}


@pytest.fixture
def auth_client(tmp_path, monkeypatch, synthetic_market):
    settings, _, _, _ = synthetic_market
    monkeypatch.setenv("DATANEXIS_ADMIN_BOOTSTRAP_TOKEN", BOOTSTRAP_TOKEN)
    database_path = (tmp_path / "accounts.sqlite3").as_posix()
    app = create_app(settings, f"sqlite:///{database_path}")
    Base.metadata.create_all(app.state.database_engine)
    with TestClient(app) as client:
        yield client, app
    app.state.database_engine.dispose()


def _bootstrap(client):
    response = client.post(
        "/auth/bootstrap",
        json={
            **ADMIN_CREDENTIALS,
            "bootstrap_token": BOOTSTRAP_TOKEN,
        },
    )
    assert response.status_code == 201
    return response.json()


def _login(client, username, password):
    response = client.post(
        "/auth/login",
        json={"username": username, "password": password},
    )
    assert response.status_code == 200
    return response.json()


def test_bootstrap_login_refresh_rotation_and_logout(auth_client):
    client, app = auth_client
    admin = _bootstrap(client)

    login = _login(
        client,
        ADMIN_CREDENTIALS["username"],
        ADMIN_CREDENTIALS["password"],
    )
    auth_header = {"Authorization": f"Bearer {login['access_token']}"}
    assert client.get("/auth/me", headers=auth_header).json() == {
        "id": admin["id"],
        "username": "admin_user",
        "role": "admin",
    }

    with app.state.database_engine.connect() as connection:
        stored = connection.exec_driver_sql(
            "SELECT password_hash FROM users WHERE id = ?",
            (admin["id"],),
        ).scalar_one()
        stored_access_hash, stored_refresh_hash = connection.exec_driver_sql(
            "SELECT access_token_hash, refresh_token_hash FROM account_sessions"
        ).one()
    assert stored.startswith("$argon2id$")
    assert login["refresh_token"] not in stored_refresh_hash
    assert login["access_token"] not in stored_access_hash

    rotated = client.post(
        "/auth/refresh",
        json={"refresh_token": login["refresh_token"]},
    )
    assert rotated.status_code == 200
    assert rotated.json()["refresh_token"] != login["refresh_token"]
    assert client.post(
        "/auth/refresh",
        json={"refresh_token": login["refresh_token"]},
    ).status_code == 401
    assert client.get("/auth/me", headers=auth_header).status_code == 401

    new_header = {"Authorization": f"Bearer {rotated.json()['access_token']}"}
    assert client.post("/auth/logout", headers=new_header).status_code == 204
    assert client.get("/auth/me", headers=new_header).status_code == 401


def test_access_and_refresh_expiration_are_enforced(auth_client):
    client, app = auth_client
    _bootstrap(client)
    tokens = _login(
        client,
        ADMIN_CREDENTIALS["username"],
        ADMIN_CREDENTIALS["password"],
    )
    header = {"Authorization": f"Bearer {tokens['access_token']}"}
    with app.state.database_engine.begin() as connection:
        connection.exec_driver_sql(
            "UPDATE account_sessions SET access_expires_at = ?",
            ("2000-01-01 00:00:00",),
        )
    assert client.get("/auth/me", headers=header).status_code == 401

    refreshed = client.post(
        "/auth/refresh",
        json={"refresh_token": tokens["refresh_token"]},
    )
    assert refreshed.status_code == 200
    with app.state.database_engine.begin() as connection:
        connection.exec_driver_sql(
            "UPDATE account_sessions SET refresh_expires_at = ?",
            ("2000-01-01 00:00:00",),
        )
    assert client.post(
        "/auth/refresh",
        json={"refresh_token": refreshed.json()["refresh_token"]},
    ).status_code == 401


def test_admin_creation_and_role_protection(auth_client):
    client, _ = auth_client
    _bootstrap(client)
    admin_tokens = _login(
        client,
        ADMIN_CREDENTIALS["username"],
        ADMIN_CREDENTIALS["password"],
    )
    admin_header = {"Authorization": f"Bearer {admin_tokens['access_token']}"}
    created = client.post(
        "/auth/admin/users",
        headers=admin_header,
        json={"username": "reader", "password": "reader-password-long-enough"},
    )
    assert created.status_code == 201
    assert created.json()["role"] == "user"
    assert "password" not in created.json()

    user_tokens = _login(client, "reader", "reader-password-long-enough")
    user_header = {"Authorization": f"Bearer {user_tokens['access_token']}"}
    assert client.post(
        "/auth/admin/users",
        headers=user_header,
        json={"username": "other", "password": "other-password-long-enough"},
    ).status_code == 403
    assert client.post(
        "/auth/admin/users",
        headers=admin_header,
        json={"username": "reader", "password": "reader-password-long-enough"},
    ).status_code == 409


def test_user_data_isolated_and_exported_per_account(auth_client):
    client, _ = auth_client
    _bootstrap(client)
    admin_tokens = _login(
        client,
        ADMIN_CREDENTIALS["username"],
        ADMIN_CREDENTIALS["password"],
    )
    admin_header = {"Authorization": f"Bearer {admin_tokens['access_token']}"}
    client.post(
        "/auth/admin/users",
        headers=admin_header,
        json={"username": "reader", "password": "reader-password-long-enough"},
    )
    user_tokens = _login(client, "reader", "reader-password-long-enough")
    user_header = {"Authorization": f"Bearer {user_tokens['access_token']}"}

    admin_indicator_set = {
        "symbol": "BTC/USDT",
        "timeframe": "1h",
        "indicators": [{"id": "ema", "instance_id": "ema-fast", "period": 20}],
    }
    reader_indicator_set = {
        "symbol": "BTC/USDT",
        "timeframe": "1h",
        "indicators": [{"id": "ema", "instance_id": "ema-fast", "period": 50}],
    }
    for header, indicator_set in (
        (admin_header, admin_indicator_set),
        (user_header, reader_indicator_set),
    ):
        response = client.put(
            "/account/data/indicator_sets/BTCUSDT-1h",
            headers=header,
            json={"data": indicator_set},
        )
        assert response.status_code == 200

    assert client.get(
        "/account/data/indicator_sets", headers=admin_header
    ).json()["items"] == [
        {"item_id": "BTCUSDT-1h", "data": admin_indicator_set}
    ]
    assert client.get(
        "/account/data/indicator_sets", headers=user_header
    ).json()["items"] == [
        {"item_id": "BTCUSDT-1h", "data": reader_indicator_set}
    ]
    updated_reader_set = {
        **reader_indicator_set,
        "indicators": [{"id": "ema", "instance_id": "ema-fast", "period": 75}],
    }
    assert client.put(
        "/account/data/indicator_sets/BTCUSDT-1h",
        headers=user_header,
        json={"data": updated_reader_set},
    ).status_code == 200
    export = client.get("/account/export", headers=user_header)
    assert export.status_code == 200
    assert export.json()["data"]["indicator_sets"] == [
        {"id": "BTCUSDT-1h", "data": updated_reader_set}
    ]
    assert client.delete(
        "/account/data/indicator_sets/BTCUSDT-1h",
        headers=user_header,
    ).status_code == 204
    assert client.delete(
        "/account/data/indicator_sets/BTCUSDT-1h",
        headers=user_header,
    ).status_code == 404
    assert client.get(
        "/account/data/indicator_sets", headers=admin_header
    ).json()["items"][0]["data"] == admin_indicator_set

    saved = client.put(
        "/account/data/notes/personal",
        headers=user_header,
        json={"data": {"text": "Study note"}},
    )
    assert saved.status_code == 200
    assert client.get(
        "/account/data/notes",
        headers=admin_header,
    ).json()["items"] == []
    assert client.get(
        "/account/data/notes",
        headers=user_header,
    ).json()["items"] == [{"item_id": "personal", "data": {"text": "Study note"}}]
    export = client.get("/account/export", headers=user_header)
    assert export.status_code == 200
    assert export.json()["data"]["notes"][0]["data"]["text"] == "Study note"
    assert client.delete(
        "/account/data/notes/personal",
        headers=user_header,
    ).status_code == 204


def test_indicator_sets_reject_malformed_and_oversized_payloads(auth_client):
    client, _ = auth_client
    _bootstrap(client)
    tokens = _login(
        client,
        ADMIN_CREDENTIALS["username"],
        ADMIN_CREDENTIALS["password"],
    )
    header = {"Authorization": f"Bearer {tokens['access_token']}"}

    malformed = client.put(
        "/account/data/indicator_sets/BTCUSDT-1h",
        headers={**header, "Content-Type": "application/json"},
        content=b'{"data":',
    )
    oversized = client.put(
        "/account/data/indicator_sets/ETHUSDT-1h",
        headers=header,
        json={"data": {"padding": "x" * (256 * 1024)}},
    )

    assert malformed.status_code == 422
    assert oversized.status_code == 422


def test_login_rate_limit_and_bootstrap_guard(auth_client):
    client, _ = auth_client
    assert client.post(
        "/auth/bootstrap",
        json={
            **ADMIN_CREDENTIALS,
            "bootstrap_token": "x" * 40,
        },
    ).status_code == 403
    _bootstrap(client)
    assert client.post(
        "/auth/bootstrap",
        json={**ADMIN_CREDENTIALS, "bootstrap_token": BOOTSTRAP_TOKEN},
    ).status_code == 409

    for _ in range(5):
        response = client.post(
            "/auth/login",
            json={"username": "missing", "password": "incorrect-password"},
        )
        assert response.status_code == 401
    throttled = client.post(
        "/auth/login",
        json={"username": "missing", "password": "incorrect-password"},
    )
    assert throttled.status_code == 429


def test_account_export_and_deletion_require_password_and_preserve_last_admin(
    auth_client,
):
    client, app = auth_client
    admin = _bootstrap(client)
    tokens = _login(
        client,
        ADMIN_CREDENTIALS["username"],
        ADMIN_CREDENTIALS["password"],
    )
    header = {"Authorization": f"Bearer {tokens['access_token']}"}

    assert client.get("/account/export", headers=header).status_code == 200
    assert client.request(
        "DELETE",
        "/auth/me",
        headers=header,
        json={"password": "wrong-password"},
    ).status_code == 401
    assert client.request(
        "DELETE",
        "/auth/me",
        headers=header,
        json={"password": ADMIN_CREDENTIALS["password"]},
    ).status_code == 409

    with app.state.database_engine.connect() as connection:
        count = connection.exec_driver_sql(
            "SELECT COUNT(*) FROM users WHERE id = ?",
            (admin["id"],),
        ).scalar_one()
    assert count == 1


def test_user_can_delete_account_and_cascaded_data(auth_client):
    client, app = auth_client
    _bootstrap(client)
    admin_tokens = _login(
        client,
        ADMIN_CREDENTIALS["username"],
        ADMIN_CREDENTIALS["password"],
    )
    admin_header = {"Authorization": f"Bearer {admin_tokens['access_token']}"}
    client.post(
        "/auth/admin/users",
        headers=admin_header,
        json={"username": "reader", "password": "reader-password-long-enough"},
    )
    user_tokens = _login(client, "reader", "reader-password-long-enough")
    user_header = {"Authorization": f"Bearer {user_tokens['access_token']}"}
    client.put(
        "/account/data/notes/private",
        headers=user_header,
        json={"data": {"text": "private"}},
    )

    deleted = client.request(
        "DELETE",
        "/auth/me",
        headers=user_header,
        json={"password": "reader-password-long-enough"},
    )
    assert deleted.status_code == 204
    assert client.get("/auth/me", headers=user_header).status_code == 401
    with app.state.database_engine.connect() as connection:
        rows = connection.exec_driver_sql(
            "SELECT COUNT(*) FROM user_data"
        ).scalar_one()
    assert rows == 0
