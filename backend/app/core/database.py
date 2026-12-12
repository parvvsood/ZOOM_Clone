"""SQLAlchemy database engine, session factory, and FastAPI dependency."""

from collections.abc import Generator
from typing import Any

from sqlalchemy import Engine, create_engine, event, inspect, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from app.core.config import get_settings


class Base(DeclarativeBase):
    """Base declarative class for all SQLAlchemy ORM models."""


def create_db_engine(database_url: str) -> Engine:
    """Create a SQLAlchemy engine with SQLite FK PRAGMA enforcement when applicable."""
    is_sqlite = database_url.startswith("sqlite")
    connect_args: dict[str, Any] = {"check_same_thread": False} if is_sqlite else {}

    db_engine = create_engine(database_url, connect_args=connect_args)

    if is_sqlite:

        @event.listens_for(db_engine, "connect")
        def _set_sqlite_pragma(dbapi_connection: Any, _connection_record: Any) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON")
            cursor.close()

    return db_engine


engine = create_db_engine(get_settings().database_url)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def _ensure_participant_token_columns(target_engine: Engine) -> None:
    """Safely add participant token columns to pre-existing SQLite databases.

    SQLAlchemy's ``create_all()`` does not alter tables that already exist.
    Existing participant rows are preserved with NULL token hashes and must
    re-join through the REST endpoint before opening a signaling WebSocket.
    """
    inspector = inspect(target_engine)
    if "participants" not in inspector.get_table_names():
        return

    existing_columns = {col["name"] for col in inspector.get_columns("participants")}
    alter_statements: list[str] = []
    if "participant_token_hash" not in existing_columns:
        alter_statements.append(
            "ALTER TABLE participants ADD COLUMN participant_token_hash VARCHAR(64)"
        )
    if "participant_token_expires_at" not in existing_columns:
        alter_statements.append(
            "ALTER TABLE participants ADD COLUMN participant_token_expires_at DATETIME"
        )

    if not alter_statements:
        return

    with target_engine.begin() as conn:
        for statement in alter_statements:
            conn.execute(text(statement))


def init_db(target_engine: Engine | None = None) -> None:
    """Import ORM models, create missing tables, and apply safe schema upgrades."""
    import app.models  # noqa: F401

    resolved_engine = target_engine or engine
    Base.metadata.create_all(bind=resolved_engine)
    _ensure_participant_token_columns(resolved_engine)


def get_db() -> Generator[Session, None, None]:
    """Yield a scoped SQLAlchemy session and ensure it is closed after the request."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
