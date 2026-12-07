import hashlib
import hmac
import json
import os
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from dotenv import load_dotenv
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import PROJECT_ROOT
from app.models.account import AccountSession, LoginAttempt, User, UserData, UserPreference
from app.schemas.auth import DataCategory


load_dotenv(PROJECT_ROOT / ".env")
ACCESS_TOKEN_SECONDS = 15 * 60
REFRESH_TOKEN_DAYS = 7
LOGIN_WINDOW = timedelta(minutes=15)
LOGIN_FAILURE_LIMIT = 5
MAX_USER_DATA_BYTES = 256 * 1024
PASSWORD_HASHER = PasswordHasher(time_cost=3, memory_cost=19_456, parallelism=1)
DUMMY_PASSWORD_HASH = PASSWORD_HASHER.hash(secrets.token_urlsafe(32))


class AuthError(RuntimeError):
    pass


class InvalidCredentials(AuthError):
    pass


class LoginThrottled(AuthError):
    pass


class InvalidRefreshToken(AuthError):
    pass


class BootstrapError(AuthError):
    pass


class BootstrapUnavailable(BootstrapError):
    pass


class BootstrapForbidden(BootstrapError):
    pass


class BootstrapComplete(BootstrapError):
    pass


class LastAdministrator(BootstrapError):
    pass


class UserAlreadyExists(AuthError):
    pass


class UserNotFound(AuthError):
    pass


class InvalidUserData(AuthError):
    pass


@dataclass(frozen=True)
class AuthenticatedUser:
    id: int
    username: str
    role: str
    session_id: int


def _token_digest(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _attempt_key(username: str, remote_address: str) -> str:
    material = f"{username.casefold()}\0{remote_address}".encode("utf-8")
    return hashlib.sha256(material).hexdigest()


def _utc(value: datetime) -> datetime:
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def _new_token_pair() -> tuple[str, str, datetime, datetime]:
    now = datetime.now(timezone.utc)
    return (
        secrets.token_urlsafe(48),
        secrets.token_urlsafe(48),
        now + timedelta(seconds=ACCESS_TOKEN_SECONDS),
        now + timedelta(days=REFRESH_TOKEN_DAYS),
    )


def _token_response(
    access_token: str,
    refresh_token: str,
) -> dict[str, Any]:
    return {
        "access_token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": ACCESS_TOKEN_SECONDS,
    }


class AuthenticationService:
    def __init__(self, sessions: sessionmaker[Session]) -> None:
        self.sessions = sessions

    def bootstrap_admin(
        self,
        bootstrap_token: str,
        username: str,
        password: str,
    ) -> User:
        expected = os.getenv("DATANEXIS_ADMIN_BOOTSTRAP_TOKEN", "")
        if len(expected) < 32:
            raise BootstrapUnavailable(
                "Admin bootstrap is disabled; configure a random token of at least 32 characters."
            )
        if not hmac.compare_digest(bootstrap_token, expected):
            raise BootstrapForbidden("Invalid admin bootstrap token.")
        with self.sessions() as session:
            if session.scalar(select(func.count()).select_from(User)):
                raise BootstrapComplete(
                    "Admin bootstrap is only available before the first account."
                )
            try:
                user = self._insert_user(session, username, password, "admin")
                session.commit()
            except IntegrityError as error:
                session.rollback()
                raise BootstrapComplete(
                    "Admin bootstrap is only available before the first account."
                ) from error
            return user

    def create_user(self, username: str, password: str) -> User:
        with self.sessions() as session:
            try:
                user = self._insert_user(session, username, password, "user")
                session.commit()
            except IntegrityError as error:
                session.rollback()
                raise UserAlreadyExists("That username is already in use.") from error
            return user

    @staticmethod
    def _insert_user(
        session: Session,
        username: str,
        password: str,
        role: str,
    ) -> User:
        user = User(
            username=username.casefold(),
            password_hash=PASSWORD_HASHER.hash(password),
            role=role,
            is_active=True,
            created_at=datetime.now(timezone.utc),
        )
        session.add(user)
        session.flush()
        return user

    def login(
        self,
        username: str,
        password: str,
        remote_address: str,
    ) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        key = _attempt_key(username, remote_address)
        with self.sessions() as session:
            session.execute(
                delete(LoginAttempt).where(
                    LoginAttempt.attempted_at < now - timedelta(days=1)
                )
            )
            attempts = session.scalar(
                select(func.count())
                .select_from(LoginAttempt)
                .where(
                    LoginAttempt.attempt_key == key,
                    LoginAttempt.attempted_at >= now - LOGIN_WINDOW,
                )
            ) or 0
            if attempts >= LOGIN_FAILURE_LIMIT:
                raise LoginThrottled("Too many login attempts. Try again later.")

            user = session.scalar(
                select(User).where(User.username == username.casefold())
            )
            encoded_hash = user.password_hash if user is not None else DUMMY_PASSWORD_HASH
            try:
                verified = PASSWORD_HASHER.verify(encoded_hash, password)
            except VerificationError:
                verified = False
            if user is None or not user.is_active or not verified:
                session.add(LoginAttempt(attempt_key=key, attempted_at=now))
                session.commit()
                raise InvalidCredentials("Invalid username or password.")

            session.execute(delete(LoginAttempt).where(LoginAttempt.attempt_key == key))
            access_token, refresh_token, access_expiry, refresh_expiry = _new_token_pair()
            token_session = AccountSession(
                user_id=user.id,
                access_token_hash=_token_digest(access_token),
                refresh_token_hash=_token_digest(refresh_token),
                access_expires_at=access_expiry,
                refresh_expires_at=refresh_expiry,
                created_at=now,
            )
            session.add(token_session)
            session.commit()
            return _token_response(access_token, refresh_token)

    def refresh(self, refresh_token: str) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        with self.sessions() as session:
            token_session = session.scalar(
                select(AccountSession)
                .where(
                    AccountSession.refresh_token_hash == _token_digest(refresh_token),
                    AccountSession.revoked_at.is_(None),
                )
                .with_for_update()
            )
            if (
                token_session is None
                or _utc(token_session.refresh_expires_at) <= now
            ):
                raise InvalidRefreshToken("Refresh token is invalid or expired.")
            user = session.get(User, token_session.user_id)
            if user is None or not user.is_active:
                token_session.revoked_at = now
                session.commit()
                raise InvalidRefreshToken("Refresh token is invalid or expired.")
            access_token, rotated_refresh, access_expiry, refresh_expiry = _new_token_pair()
            token_session.access_token_hash = _token_digest(access_token)
            token_session.refresh_token_hash = _token_digest(rotated_refresh)
            token_session.access_expires_at = access_expiry
            token_session.refresh_expires_at = refresh_expiry
            session.commit()
            return _token_response(access_token, rotated_refresh)

    def authenticate(self, access_token: str) -> AuthenticatedUser:
        now = datetime.now(timezone.utc)
        with self.sessions() as session:
            token_session = session.scalar(
                select(AccountSession).where(
                    AccountSession.access_token_hash == _token_digest(access_token),
                    AccountSession.revoked_at.is_(None),
                )
            )
            if (
                token_session is None
                or _utc(token_session.access_expires_at) <= now
            ):
                raise InvalidCredentials("Authentication required.")
            user = session.get(User, token_session.user_id)
            if user is None or not user.is_active:
                raise InvalidCredentials("Authentication required.")
            return AuthenticatedUser(
                id=user.id,
                username=user.username,
                role=user.role,
                session_id=token_session.id,
            )

    def logout(self, session_id: int) -> None:
        with self.sessions() as session:
            token_session = session.get(AccountSession, session_id)
            if token_session is not None and token_session.revoked_at is None:
                token_session.revoked_at = datetime.now(timezone.utc)
                session.commit()

    def get_user(self, user_id: int) -> User:
        with self.sessions() as session:
            user = session.get(User, user_id)
            if user is None or not user.is_active:
                raise UserNotFound("Account no longer exists.")
            return user

    def save_user_data(
        self,
        user_id: int,
        category: DataCategory,
        item_id: str,
        payload: dict[str, Any],
    ) -> None:
        try:
            encoded = json.dumps(payload, allow_nan=False, separators=(",", ":"))
        except (TypeError, ValueError) as error:
            raise InvalidUserData("Account data must be finite JSON values.") from error
        if len(encoded.encode("utf-8")) > MAX_USER_DATA_BYTES:
            raise InvalidUserData("Account data exceeds the allowed size.")
        if category == "preferences" and item_id != "default":
            raise InvalidUserData("Preferences use the item id 'default'.")

        now = datetime.now(timezone.utc)
        with self.sessions() as session:
            if category == "preferences":
                record = session.get(UserPreference, user_id)
                if record is None:
                    session.add(
                        UserPreference(
                            user_id=user_id,
                            values=payload,
                            updated_at=now,
                        )
                    )
                else:
                    record.values = payload
                    record.updated_at = now
            else:
                record = session.scalar(
                    select(UserData).where(
                        UserData.user_id == user_id,
                        UserData.category == category,
                        UserData.item_id == item_id,
                    )
                )
                if record is None:
                    session.add(
                        UserData(
                            user_id=user_id,
                            category=category,
                            item_id=item_id,
                            payload=payload,
                            created_at=now,
                            updated_at=now,
                        )
                    )
                else:
                    record.payload = payload
                    record.updated_at = now
            session.commit()

    def list_user_data(
        self,
        user_id: int,
        category: DataCategory,
    ) -> list[dict[str, Any]]:
        with self.sessions() as session:
            if category == "preferences":
                record = session.get(UserPreference, user_id)
                if record is None:
                    return []
                return [{"item_id": "default", "data": record.values}]
            records = session.scalars(
                select(UserData)
                .where(
                    UserData.user_id == user_id,
                    UserData.category == category,
                )
                .order_by(UserData.item_id)
            )
            return [
                {"item_id": record.item_id, "data": record.payload}
                for record in records
            ]

    def delete_user_data(
        self,
        user_id: int,
        category: DataCategory,
        item_id: str,
    ) -> bool:
        with self.sessions() as session:
            if category == "preferences":
                record = session.get(UserPreference, user_id)
                if record is None or item_id != "default":
                    return False
                session.delete(record)
            else:
                record = session.scalar(
                    select(UserData).where(
                        UserData.user_id == user_id,
                        UserData.category == category,
                        UserData.item_id == item_id,
                    )
                )
                if record is None:
                    return False
                session.delete(record)
            session.commit()
            return True

    def export_user_data(self, user_id: int) -> dict[str, Any]:
        with self.sessions() as session:
            user = session.get(User, user_id)
            if user is None:
                raise UserNotFound("Account no longer exists.")
            preferences = session.get(UserPreference, user_id)
            records = list(session.scalars(
                select(UserData)
                .where(UserData.user_id == user_id)
                .order_by(UserData.category, UserData.item_id)
            ))
            return {
                "username": user.username,
                "role": user.role,
                "preferences": preferences.values if preferences else {},
                "data": {
                    category: [
                        {"id": item.item_id, "data": item.payload}
                        for item in records
                        if item.category == category
                    ]
                    for category in (
                        "drawings",
                        "layouts",
                        "watchlists",
                        "notes",
                        "reading_history",
                        "indicator_sets",
                    )
                },
            }

    def delete_account(self, user_id: int, password: str) -> None:
        with self.sessions() as session:
            user = session.get(User, user_id)
            if user is None:
                raise UserNotFound("Account no longer exists.")
            try:
                verified = PASSWORD_HASHER.verify(user.password_hash, password)
            except VerificationError:
                verified = False
            if not verified:
                raise InvalidCredentials("Invalid username or password.")
            if user.role == "admin":
                admins = session.scalar(
                    select(func.count()).select_from(User).where(
                        User.role == "admin",
                        User.is_active.is_(True),
                    )
                ) or 0
                if admins <= 1:
                    raise LastAdministrator(
                        "The last administrator account cannot be deleted."
                    )
            session.delete(user)
            session.commit()
