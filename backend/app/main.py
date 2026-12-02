from fastapi import FastAPI

from app.core.config import Settings, get_settings
from app.core.database import create_database_engine, create_session_factory
from app.api.routes import router
from app.services.authentication import AuthenticationService
from ml.registry import ModelRegistry


def create_app(
    settings: Settings | None = None,
    database_url_override: str | None = None,
) -> FastAPI:
    application = FastAPI(title="Datanexis API")
    application.state.settings = settings or get_settings()
    application.state.model_registry = ModelRegistry(application.state.settings)
    engine = create_database_engine(database_url_override)
    application.state.database_engine = engine
    application.state.auth_service = AuthenticationService(
        create_session_factory(engine)
    )
    application.include_router(router)
    return application


app = create_app()
