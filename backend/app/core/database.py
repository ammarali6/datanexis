import os
from pathlib import Path

from sqlalchemy import Engine, create_engine, event
from sqlalchemy.orm import Session, sessionmaker


PROJECT_ROOT = Path(__file__).resolve().parents[3]
DEFAULT_DATABASE_PATH = PROJECT_ROOT / "data" / "datanexis.sqlite3"


def database_url() -> str:
    configured = os.getenv("DATANEXIS_DATABASE_URL")
    if configured:
        return configured
    return "sqlite:///" + DEFAULT_DATABASE_PATH.as_posix()


def create_database_engine(url: str | None = None) -> Engine:
    resolved_url = url or database_url()
    connect_args = {"check_same_thread": False} if resolved_url.startswith("sqlite") else {}
    if resolved_url.startswith("sqlite:///") and ":memory:" not in resolved_url:
        database_path = Path(resolved_url.removeprefix("sqlite:///"))
        database_path.parent.mkdir(parents=True, exist_ok=True)
    engine = create_engine(
        resolved_url,
        connect_args=connect_args,
        pool_pre_ping=True,
    )
    if resolved_url.startswith("sqlite"):
        @event.listens_for(engine, "connect")
        def enable_sqlite_foreign_keys(connection, _record) -> None:
            cursor = connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()
    return engine


def create_session_factory(engine: Engine) -> sessionmaker[Session]:
    return sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
