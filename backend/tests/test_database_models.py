"""Automated tests for SQLite configuration, ORM models, security helpers, and startup."""

from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, sessionmaker

from app.core import database
from app.core.database import create_db_engine, get_db
from app.core.security import generate_host_token, hash_host_token, verify_host_token
from app.main import create_app
from app.models.meeting import Meeting, MeetingStatus, Participant, ParticipantRole


def test_tables_columns_and_indexes_initialized(db_engine: Engine) -> None:
    """Verify both tables, expected columns, and unique index on meeting_code exist."""
    inspector = inspect(db_engine)
    table_names = set(inspector.get_table_names())
    assert {"meetings", "participants"}.issubset(table_names)

    meeting_columns = {col["name"] for col in inspector.get_columns("meetings")}
    assert meeting_columns == {
        "id",
        "meeting_code",
        "title",
        "description",
        "scheduled_at",
        "duration_minutes",
        "status",
        "host_name",
        "host_token_hash",
        "created_at",
        "started_at",
        "ended_at",
    }

    participant_columns = {col["name"] for col in inspector.get_columns("participants")}
    assert participant_columns == {
        "id",
        "meeting_id",
        "display_name",
        "role",
        "joined_at",
        "left_at",
        "participant_token_hash",
        "participant_token_expires_at",
    }

    meeting_indexes = inspector.get_indexes("meetings")
    meeting_code_indexes = [
        idx for idx in meeting_indexes if idx["column_names"] == ["meeting_code"]
    ]
    assert meeting_code_indexes
    assert any(idx["unique"] for idx in meeting_code_indexes)


def test_sqlite_foreign_keys_pragma_enabled(db_session: Session) -> None:
    """Verify PRAGMA foreign_keys=ON is active on SQLite connections."""
    fk_enabled = db_session.execute(text("PRAGMA foreign_keys")).scalar_one()
    assert fk_enabled == 1


def test_foreign_key_constraint_rejects_orphan_participant(db_session: Session) -> None:
    """Inserting a participant with a nonexistent meeting_id must raise IntegrityError."""
    orphan = Participant(
        meeting_id=99999,
        display_name="Orphan Guest",
        role=ParticipantRole.PARTICIPANT.value,
    )
    db_session.add(orphan)

    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_meeting_defaults_relationships_and_cascade_delete(db_session: Session) -> None:
    """Verify defaults, relationship traversal, and ORM/SQLite cascade deletion."""
    raw_token = generate_host_token()
    meeting = Meeting(
        meeting_code="123-456-7890",
        title="Architecture Review",
        scheduled_at=datetime.now(timezone.utc),
        host_name="Parv Sood",
        host_token_hash=hash_host_token(raw_token),
    )
    db_session.add(meeting)
    db_session.flush()

    assert meeting.status == MeetingStatus.SCHEDULED.value
    assert meeting.duration_minutes == 30
    assert meeting.created_at is not None

    host_participant = Participant(
        meeting_id=meeting.id,
        display_name="Parv Sood",
        role=ParticipantRole.HOST.value,
    )
    guest_participant = Participant(
        meeting_id=meeting.id,
        display_name="Alex Rivera",
    )
    db_session.add_all([host_participant, guest_participant])
    db_session.commit()
    db_session.refresh(meeting)

    assert guest_participant.role == ParticipantRole.PARTICIPANT.value
    assert len(meeting.participants) == 2
    assert host_participant.meeting.meeting_code == "123-456-7890"

    db_session.delete(meeting)
    db_session.commit()

    remaining = db_session.query(Participant).count()
    assert remaining == 0


def test_sql_level_cascade_delete_enforced_by_sqlite_fk(db_session: Session) -> None:
    """Verify raw SQL DELETE on meetings cascades to participants via PRAGMA foreign_keys."""
    meeting = Meeting(
        meeting_code="555-666-7777",
        title="SQL Cascade Check",
        scheduled_at=datetime.now(timezone.utc),
        host_name="Host",
        host_token_hash=hash_host_token(generate_host_token()),
    )
    db_session.add(meeting)
    db_session.flush()
    db_session.add(Participant(meeting_id=meeting.id, display_name="Guest"))
    db_session.commit()

    db_session.execute(text("DELETE FROM meetings WHERE id = :mid"), {"mid": meeting.id})
    db_session.commit()

    assert db_session.query(Participant).count() == 0


def test_unique_and_check_constraints(db_session: Session) -> None:
    """Verify unique meeting_code and check constraints for status, duration, and role."""
    token_hash = hash_host_token(generate_host_token())
    meeting = Meeting(
        meeting_code="842-910-3574",
        title="Original Meeting",
        scheduled_at=datetime.now(timezone.utc),
        host_name="Host",
        host_token_hash=token_hash,
    )
    db_session.add(meeting)
    db_session.commit()

    duplicate = Meeting(
        meeting_code="842-910-3574",
        title="Duplicate Meeting",
        scheduled_at=datetime.now(timezone.utc),
        host_name="Host",
        host_token_hash=token_hash,
    )
    db_session.add(duplicate)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    bad_status = Meeting(
        meeting_code="111-222-3333",
        title="Bad Status",
        scheduled_at=datetime.now(timezone.utc),
        status="cancelled",
        host_name="Host",
        host_token_hash=token_hash,
    )
    db_session.add(bad_status)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    bad_duration = Meeting(
        meeting_code="111-222-4444",
        title="Bad Duration",
        scheduled_at=datetime.now(timezone.utc),
        duration_minutes=0,
        host_name="Host",
        host_token_hash=token_hash,
    )
    db_session.add(bad_duration)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()

    bad_role = Participant(
        meeting_id=meeting.id,
        display_name="Invalid Role",
        role="admin",
    )
    db_session.add(bad_role)
    with pytest.raises(IntegrityError):
        db_session.commit()
    db_session.rollback()


def test_host_token_hashing_verification_and_redaction(db_session: Session) -> None:
    """Verify SHA-256 hashing, hmac verification, repr redaction, and public dict allowlist."""
    raw_token = generate_host_token()
    stored_hash = hash_host_token(raw_token)

    assert len(stored_hash) == 64
    assert stored_hash != raw_token
    assert verify_host_token(raw_token, stored_hash) is True
    assert verify_host_token("wrong-token", stored_hash) is False
    assert verify_host_token("", stored_hash) is False

    meeting = Meeting(
        meeting_code="999-888-7777",
        title="Token Safety Check",
        scheduled_at=datetime.now(timezone.utc),
        host_name="Parv",
        host_token_hash=stored_hash,
    )
    db_session.add(meeting)
    db_session.commit()
    db_session.refresh(meeting)

    rendered_repr = repr(meeting)
    assert raw_token not in rendered_repr
    assert stored_hash not in rendered_repr
    assert "[REDACTED]" in rendered_repr

    public_data = meeting.to_public_dict()
    assert "host_token" not in public_data
    assert "host_token_hash" not in public_data
    assert public_data["meeting_code"] == "999-888-7777"
    assert public_data["title"] == "Token Safety Check"


def test_get_db_yields_and_closes_session(
    monkeypatch: pytest.MonkeyPatch,
    db_engine: Engine,
) -> None:
    """Verify get_db dependency yields a usable session bound to SessionLocal."""
    TestSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=db_engine)
    monkeypatch.setattr(database, "SessionLocal", TestSessionLocal)

    generator = get_db()
    session = next(generator)
    assert session.execute(text("SELECT 1")).scalar_one() == 1
    with pytest.raises(StopIteration):
        next(generator)


def test_utc_datetime_persistence_and_retrieval(db_session: Session) -> None:
    """Verify timestamps normalize to UTC on write and return tz-aware UTC on read."""
    ist_tz = timezone(timedelta(hours=5, minutes=30))
    scheduled_ist = datetime(2026, 12, 13, 15, 30, 0, tzinfo=ist_tz)
    expected_utc = datetime(2026, 12, 13, 10, 0, 0, tzinfo=timezone.utc)

    meeting = Meeting(
        meeting_code="246-810-1214",
        title="UTC Persistence Check",
        scheduled_at=scheduled_ist,
        host_name="Host",
        host_token_hash=hash_host_token(generate_host_token()),
    )
    db_session.add(meeting)
    db_session.flush()
    participant = Participant(meeting_id=meeting.id, display_name="Guest")
    db_session.add(participant)
    db_session.commit()

    db_session.expire_all()
    fetched_meeting = (
        db_session.query(Meeting).filter_by(meeting_code="246-810-1214").one()
    )
    fetched_participant = db_session.query(Participant).filter_by(
        meeting_id=fetched_meeting.id
    ).one()

    assert fetched_meeting.scheduled_at.tzinfo == timezone.utc
    assert fetched_meeting.scheduled_at == expected_utc
    assert fetched_meeting.created_at.tzinfo == timezone.utc
    assert fetched_participant.joined_at.tzinfo == timezone.utc


def test_fastapi_lifespan_initializes_database_and_health(tmp_path: Path) -> None:
    """Verify FastAPI startup creates tables in the target SQLite file and serves /api/health."""
    db_file = tmp_path / "lifespan_test.db"
    test_engine = create_db_engine(f"sqlite:///{db_file}")

    try:
        test_app = create_app(db_engine=test_engine)
        with TestClient(test_app) as client:
            response = client.get("/api/health")
            assert response.status_code == 200
            assert response.json() == {"status": "ok"}

        assert db_file.exists()
        tables = set(inspect(test_engine).get_table_names())
        assert {"meetings", "participants"}.issubset(tables)
    finally:
        test_engine.dispose()
