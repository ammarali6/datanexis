from fastapi import FastAPI

from app.core.config import Settings, get_settings
from app.api.routes import router
from app.services.supabase_auth import SupabaseJWTVerifier
from ml.registry import ModelRegistry


def create_app(
    settings: Settings | None = None,
    database_url_override: str | None = None,
) -> FastAPI:
    application = FastAPI(title="Datanexis API")
    application.state.settings = settings or get_settings()
    application.state.model_registry = ModelRegistry(application.state.settings)
    application.state.supabase_jwt_verifier = (
        SupabaseJWTVerifier(application.state.settings.supabase_url)
        if application.state.settings.supabase_url
        else None
    )
    application.include_router(router)
    return application


app = create_app()
