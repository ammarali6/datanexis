from fastapi import FastAPI

from app.core.config import Settings, get_settings
from app.api.routes import router
from ml.registry import ModelRegistry


def create_app(settings: Settings | None = None) -> FastAPI:
    application = FastAPI(title="Datanexis API")
    application.state.settings = settings or get_settings()
    application.state.model_registry = ModelRegistry(application.state.settings)
    application.include_router(router)
    return application


app = create_app()
