from __future__ import annotations

import time

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.api.routes import get_current_user
from app.services.supabase_auth import (
    InvalidSupabaseToken,
    SupabaseAuthNotConfigured,
    SupabaseJWTVerifier,
    SupabaseJWKSUnavailable,
    SupabaseUser,
)


PROJECT_URL = "https://unit-test-project.supabase.co"
ISSUER = f"{PROJECT_URL}/auth/v1"


@pytest.fixture
def signing_material():
    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_jwk = jwt.algorithms.RSAAlgorithm.to_jwk(private_key.public_key(), as_dict=True)
    public_jwk.update({"kid": "offline-test-key", "alg": "RS256", "use": "sig", "key_ops": None})
    return private_key, {"keys": [public_jwk]}


def make_token(private_key, **overrides):
    now = int(time.time())
    claims = {
        "iss": ISSUER,
        "aud": "authenticated",
        "sub": "00000000-0000-4000-8000-000000000001",
        "role": "authenticated",
        "email": "unit@example.test",
        "iat": now,
        "exp": now + 300,
    }
    claims.update(overrides)
    return jwt.encode(claims, private_key, algorithm="RS256", headers={"kid": "offline-test-key"})


def verifier_for(jwks):
    loaded_urls = []

    def load(url):
        loaded_urls.append(url)
        return jwks

    return SupabaseJWTVerifier(PROJECT_URL, jwks_loader=load), loaded_urls


def test_verifies_asymmetric_supabase_token_and_loads_expected_jwks(signing_material):
    private_key, jwks = signing_material
    verifier, loaded_urls = verifier_for(jwks)

    user = verifier.verify(make_token(private_key))

    assert user == SupabaseUser(
        id="00000000-0000-4000-8000-000000000001",
        email="unit@example.test",
    )
    assert loaded_urls == [f"{ISSUER}/.well-known/jwks.json"]


@pytest.mark.parametrize(
    "claims",
    [
        {"exp": 1},
        {"aud": "anon"},
        {"iss": "https://other.supabase.co/auth/v1"},
        {"role": "service_role"},
        {"sub": ""},
    ],
)
def test_rejects_expired_or_wrong_identity_claims(signing_material, claims):
    private_key, jwks = signing_material
    verifier, _ = verifier_for(jwks)

    with pytest.raises(InvalidSupabaseToken):
        verifier.verify(make_token(private_key, **claims))


def test_rejects_tampered_token(signing_material):
    private_key, jwks = signing_material
    verifier, _ = verifier_for(jwks)
    token = make_token(private_key)
    parts = token.split(".")
    token = ".".join([parts[0], parts[1], "A" * len(parts[2])])

    with pytest.raises(InvalidSupabaseToken):
        verifier.verify(token)


def test_jwks_network_errors_are_distinguished_from_bad_tokens(signing_material):
    private_key, _ = signing_material

    def unavailable(_url):
        raise OSError("offline")

    verifier = SupabaseJWTVerifier(PROJECT_URL, jwks_loader=unavailable)
    with pytest.raises(SupabaseJWKSUnavailable):
        verifier.verify(make_token(private_key))


def test_auth_dependency_fails_closed_and_accepts_verified_subject(signing_material):
    private_key, jwks = signing_material
    verifier, _ = verifier_for(jwks)
    application = FastAPI()
    application.state.supabase_jwt_verifier = verifier

    @application.get("/whoami")
    def whoami(user: SupabaseUser = Depends(get_current_user)):
        return {"id": user.id}

    client = TestClient(application)
    assert client.get("/whoami").status_code == 401
    assert client.get("/whoami", headers={"Authorization": "Basic abc"}).status_code == 401
    assert client.get(
        "/whoami", headers={"Authorization": f"Bearer {make_token(private_key)}"}
    ).json() == {"id": "00000000-0000-4000-8000-000000000001"}

    application.state.supabase_jwt_verifier = None
    response = client.get("/whoami", headers={"Authorization": "Bearer token"})
    assert response.status_code == 503


def test_jwks_outage_returns_service_unavailable(signing_material):
    private_key, _ = signing_material

    def unavailable(_url):
        raise OSError("offline")

    application = FastAPI()
    application.state.supabase_jwt_verifier = SupabaseJWTVerifier(
        PROJECT_URL, jwks_loader=unavailable
    )

    @application.get("/whoami")
    def whoami(user: SupabaseUser = Depends(get_current_user)):
        return {"id": user.id}

    response = TestClient(application).get(
        "/whoami", headers={"Authorization": f"Bearer {make_token(private_key)}"}
    )
    assert response.status_code == 503


def test_invalid_project_url_is_rejected():
    for value in (
        "http://unit-test-project.supabase.co",
        "https://evil.example/unit-test-project.supabase.co",
        "https://unit-test-project.supabase.co/path",
    ):
        with pytest.raises(SupabaseAuthNotConfigured):
            SupabaseJWTVerifier(value)
