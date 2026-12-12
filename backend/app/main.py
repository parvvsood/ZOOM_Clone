"""FastAPI application entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import Engine

from app.api.routes.health import router as health_router
from app.api.routes.meetings import router as meetings_router
from app.core.config import get_settings
from app.core.database import init_db


def create_app(db_engine: Engine | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        init_db(db_engine)
        yield

    application = FastAPI(
        title=settings.app_name,
        description="REST API for creating, scheduling, listing, joining, updating, and ending meetings.",
        version="0.1.0",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    application.include_router(health_router)
    application.include_router(meetings_router)
    return application


app = create_app()
