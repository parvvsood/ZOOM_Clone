"""Pytest fixtures providing isolated temporary SQLite databases."""

from collections.abc import Generator
from pathlib import Path

import pytest
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.database import create_db_engine, init_db


@pytest.fixture
def temp_db_path(tmp_path: Path) -> Path:
    """Return a path to a temporary SQLite database file inside pytest tmp_path."""
    return tmp_path / "test_zoom_clone.db"


@pytest.fixture
def db_engine(temp_db_path: Path) -> Generator[Engine, None, None]:
    """Create and initialize an isolated temporary SQLite engine."""
    test_engine = create_db_engine(f"sqlite:///{temp_db_path}")
    init_db(test_engine)
    try:
        yield test_engine
    finally:
        test_engine.dispose()


@pytest.fixture
def db_session(db_engine: Engine) -> Generator[Session, None, None]:
    """Yield a SQLAlchemy session bound to the isolated temporary SQLite engine."""
    TestingSessionLocal = sessionmaker(
        autocommit=False,
        autoflush=False,
        bind=db_engine,
    )
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
