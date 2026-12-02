from datetime import datetime

from pydantic import BaseModel, ConfigDict

from app.schemas.evidence import EDUCATIONAL_DISCLAIMER


class ExplanationSection(BaseModel):
    title: str
    text: str


class EvidenceExplanationPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    schema_version: str
    symbol: str | None
    timeframe: str | None
    as_of: datetime | None
    sections: list[ExplanationSection]
    glossary: dict[str, str]
    used_fallback: bool
    disclaimer: str = EDUCATIONAL_DISCLAIMER
