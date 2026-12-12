"""Verify Supabase Auth access tokens using the project's public JWKS."""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import urlsplit

import httpx
import jwt


ALLOWED_ALGORITHMS = frozenset({"ES256", "RS256", "EdDSA"})
JWKS_CACHE_SECONDS = 600
JWKS_REFRESH_COOLDOWN_SECONDS = 30


class SupabaseAuthError(RuntimeError):
    """Base class for fail-closed Supabase token verification failures."""


class SupabaseAuthNotConfigured(SupabaseAuthError):
    pass


class SupabaseJWKSUnavailable(SupabaseAuthError):
    pass


class InvalidSupabaseToken(SupabaseAuthError):
    pass


@dataclass(frozen=True)
class SupabaseUser:
    id: str
    email: str | None
    role: str = "authenticated"


JWKSLoader = Callable[[str], dict[str, Any]]


def _fetch_jwks(url: str) -> dict[str, Any]:
    try:
        response = httpx.get(url, timeout=4.0, follow_redirects=False)
        response.raise_for_status()
        payload = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise SupabaseJWKSUnavailable(
            "Supabase signing keys are temporarily unavailable."
        ) from exc
    if not isinstance(payload, dict) or not isinstance(payload.get("keys"), list):
        raise SupabaseJWKSUnavailable("Supabase returned an invalid signing-key set.")
    return payload


class SupabaseJWTVerifier:
    """Verify asymmetric Supabase JWTs with issuer and audience validation.

    The ten-minute cache is bounded to Supabase's documented JWKS edge-cache
    window. Tests inject a local loader so verification never calls Supabase.
    Legacy HS256 tokens are deliberately unsupported: this service never reads
    or stores the project's JWT signing secret.
    """

    def __init__(
        self,
        supabase_url: str | None,
        *,
        jwks_loader: JWKSLoader = _fetch_jwks,
        cache_seconds: int = JWKS_CACHE_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.project_url = self._validate_project_url(supabase_url)
        self.issuer = f"{self.project_url}/auth/v1"
        self.jwks_url = f"{self.issuer}/.well-known/jwks.json"
        self._jwks_loader = jwks_loader
        self._cache_seconds = min(max(cache_seconds, 0), JWKS_CACHE_SECONDS)
        self._clock = clock
        self._lock = threading.Lock()
        self._jwks: dict[str, Any] | None = None
        self._expires_at = 0.0
        self._last_refresh = float("-inf")

    @staticmethod
    def _validate_project_url(value: str | None) -> str:
        if not value:
            raise SupabaseAuthNotConfigured("SUPABASE_URL is not configured.")
        candidate = value.rstrip("/")
        parsed = urlsplit(candidate)
        if (
            parsed.scheme != "https"
            or not parsed.hostname
            or not parsed.hostname.endswith(".supabase.co")
            or parsed.username
            or parsed.password
            or parsed.query
            or parsed.fragment
            or parsed.path
        ):
            raise SupabaseAuthNotConfigured(
                "SUPABASE_URL must be an HTTPS Supabase project URL."
            )
        return candidate

    def _key_for(self, kid: str, alg: str) -> jwt.PyJWK:
        now = self._clock()
        with self._lock:
            cached_keys = self._jwks.get("keys", []) if self._jwks else []
            matching = next(
                (
                    item
                    for item in cached_keys
                    if item.get("kid") == kid
                    and (not item.get("alg") or item.get("alg") == alg)
                    and item.get("use", "sig") == "sig"
                    and "verify" in (item.get("key_ops") or ["verify"])
                ),
                None,
            )
            if matching and now < self._expires_at:
                try:
                    return jwt.PyJWK.from_dict(matching)
                except jwt.PyJWTError as exc:
                    raise InvalidSupabaseToken("Token signing key is invalid.") from exc

            should_refresh = (
                self._jwks is None
                or now >= self._expires_at
                or now - self._last_refresh >= JWKS_REFRESH_COOLDOWN_SECONDS
            )
            if should_refresh:
                try:
                    self._jwks = self._jwks_loader(self.jwks_url)
                except SupabaseJWKSUnavailable:
                    raise
                except Exception as exc:  # keep loader failures fail-closed
                    raise SupabaseJWKSUnavailable(
                        "Supabase signing keys are temporarily unavailable."
                    ) from exc
                self._last_refresh = now
                self._expires_at = now + self._cache_seconds

            keys = self._jwks.get("keys", []) if self._jwks else []
            matching = next(
                (
                    item
                    for item in keys
                    if item.get("kid") == kid
                    and (not item.get("alg") or item.get("alg") == alg)
                    and item.get("use", "sig") == "sig"
                    and "verify" in (item.get("key_ops") or ["verify"])
                ),
                None,
            )
            if matching is None:
                raise InvalidSupabaseToken("Token signing key is not trusted.")
            try:
                return jwt.PyJWK.from_dict(matching)
            except jwt.PyJWTError as exc:
                raise InvalidSupabaseToken("Token signing key is invalid.") from exc

    def verify(self, token: str) -> SupabaseUser:
        try:
            header = jwt.get_unverified_header(token)
        except jwt.PyJWTError as exc:
            raise InvalidSupabaseToken("Invalid bearer token.") from exc

        alg = header.get("alg")
        kid = header.get("kid")
        if alg not in ALLOWED_ALGORITHMS or not isinstance(kid, str) or not kid:
            raise InvalidSupabaseToken("Unsupported bearer token signing key.")

        signing_key = self._key_for(kid, alg)
        if signing_key.algorithm_name != alg:
            raise InvalidSupabaseToken("Token algorithm does not match its signing key.")
        try:
            claims = jwt.decode(
                token,
                signing_key.key,
                algorithms=[alg],
                audience="authenticated",
                issuer=self.issuer,
                options={"require": ["exp", "sub", "iss", "aud", "role"]},
            )
        except jwt.PyJWTError as exc:
            raise InvalidSupabaseToken("Bearer token is invalid or expired.") from exc

        subject = claims.get("sub")
        role = claims.get("role")
        email = claims.get("email")
        if not isinstance(subject, str) or not subject:
            raise InvalidSupabaseToken("Bearer token has no user identity.")
        if role != "authenticated":
            raise InvalidSupabaseToken("Bearer token is not an authenticated user token.")
        if email is not None and not isinstance(email, str):
            raise InvalidSupabaseToken("Bearer token email claim is invalid.")
        return SupabaseUser(id=subject, email=email)
