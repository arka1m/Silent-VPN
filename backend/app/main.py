from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.routes import admin, auth, billing, devices, downloads, health, servers, support, users
from app.core.config import get_settings
from app.core.database import Base, SessionLocal, engine, ensure_schema_columns
from app.services.seed import seed_initial_data


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    ensure_schema_columns()
    db = SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    application = FastAPI(
        title=settings.app_name,
        version="0.2.0",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list(),
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type", "X-Node-Secret"],
        allow_private_network=True,
    )

    prefix = settings.api_v1_prefix
    application.include_router(health.router, prefix=prefix)
    application.include_router(auth.router, prefix=prefix)
    application.include_router(users.router, prefix=prefix)
    application.include_router(servers.router, prefix=prefix)
    application.include_router(devices.router, prefix=prefix)
    application.include_router(support.router, prefix=prefix)
    application.include_router(admin.router, prefix=prefix)
    application.include_router(downloads.router, prefix=prefix)
    application.include_router(billing.router, prefix=prefix)
    return application


app = create_app()
