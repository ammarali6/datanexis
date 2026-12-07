from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class CredentialsPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=3, max_length=32, pattern=r"^[A-Za-z0-9._-]+$")
    password: str = Field(min_length=12, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return value.lower()


class BootstrapAdminPayload(CredentialsPayload):
    bootstrap_token: str = Field(min_length=32, max_length=512)


class RefreshPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    refresh_token: str = Field(min_length=32, max_length=256)


class TokenPayload(BaseModel):
    access_token: str
    refresh_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int


class UserPayload(BaseModel):
    id: int
    username: str
    role: Literal["admin", "user"]


class AdminCreateUserPayload(CredentialsPayload):
    pass


class DeleteAccountPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    password: str = Field(min_length=1, max_length=128)


DataCategory = Literal[
    "preferences",
    "drawings",
    "layouts",
    "watchlists",
    "notes",
    "reading_history",
    "indicator_sets",
]


class UserDataPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    data: dict[str, Any]


class UserDataItemPayload(BaseModel):
    item_id: str
    data: dict[str, Any]


class UserDataListPayload(BaseModel):
    category: DataCategory
    items: list[UserDataItemPayload]
