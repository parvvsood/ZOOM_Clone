"""FastAPI application entry point."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import Engine

from app.api.routes.health import router as health_router
from app.api.routes.meetings import router as meetings_router
from app.api.ws.rooms import router as ws_rooms_router
from app.core.config import get_settings
from app.core.database import init_db
from app.services.signaling_manager import SignalingManager


def create_app(
    db_engine: Engine | None = None,
    signaling_manager: SignalingManager | None = None,
) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    settings = get_settings()

    @asynccontextmanager
    async def lifespan(_: FastAPI) -> AsyncIterator[None]:
        init_db(db_engine)
        yield

    application = FastAPI(
        title=settings.app_name,
        description="REST and WebSocket signaling API for meetings, scheduling, joining, and real-time room coordination.",
        version="0.1.0",
        lifespan=lifespan,
    )
    application.state.signaling_manager = signaling_manager or SignalingManager()

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Accept", "Authorization", "Content-Type", "X-Host-Token"],
    )

    application.include_router(health_router)
    application.include_router(meetings_router)
    application.include_router(ws_rooms_router)
    return application


app = create_app()
