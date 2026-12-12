"""Automated REST API tests for /api/meetings endpoints."""

import re
from collections.abc import Generator
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.database import get_db
from app.core.security import generate_host_token, hash_host_token
from app.main import create_app
from app.models.meeting import Meeting, MeetingStatus, Participant


@pytest.fixture
def api_client(db_engine: Engine) -> Generator[TestClient, None, None]:
    """Provide a FastAPI TestClient wired to the isolated temporary SQLite engine."""
    TestingSessionLocal = sessionmaker(
        autocommit=False,
        autoflush=False,
        bind=db_engine,
    )

    def _override_get_db() -> Generator[Session, None, None]:
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    test_app = create_app(db_engine=db_engine)
    test_app.dependency_overrides[get_db] = _override_get_db

    with TestClient(test_app) as client:
        yield client

    test_app.dependency_overrides.clear()


def _future_iso(hours: int = 2) -> str:
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat()


def _assert_no_token_leak(payload: dict) -> None:
    serialized = str(payload)
    assert "host_token_hash" not in payload
    assert "host_token" not in payload
    assert "host_token_hash" not in serialized
    assert "participant_token_hash" not in serialized
    assert "participant_token" not in serialized


def test_create_instant_meeting_returns_one_time_token_and_stores_hash(
    api_client: TestClient,
    db_session: Session,
) -> None:
    resp = api_client.post(
        "/api/meetings",
        json={
            "is_instant": True,
            "title": "  Instant Engineering Sync  ",
            "description": "Quick check-in",
            "duration_minutes": 45,
            "host_name": "  Parv Sood  ",
        },
    )
    assert resp.status_code == 201
    data = resp.json()

    assert re.fullmatch(r"\d{3}-\d{3}-\d{4}", data["meeting_code"])
    assert data["title"] == "Instant Engineering Sync"
    assert data["host_name"] == "Parv Sood"
    assert data["status"] == "active"
    assert data["duration_minutes"] == 45
    assert data["started_at"] is not None
    assert data["ended_at"] is None
    assert len(data["host_token"]) >= 32
    assert "host_token_hash" not in data

    db_row = (
        db_session.query(Meeting)
        .filter_by(meeting_code=data["meeting_code"])
        .one()
    )
    assert db_row.host_token_hash != data["host_token"]
    assert db_row.host_token_hash == hash_host_token(data["host_token"])
    assert db_row.started_at is not None
    assert db_row.started_at.tzinfo == timezone.utc


def test_create_scheduled_meeting_normalizes_utc_and_generates_unique_codes(
    api_client: TestClient,
) -> None:
    ist_tz = timezone(timedelta(hours=5, minutes=30))
    future_ist = (datetime.now(ist_tz) + timedelta(hours=3)).replace(microsecond=0)
    expected_utc = future_ist.astimezone(timezone.utc)

    resp1 = api_client.post(
        "/api/meetings",
        json={
            "is_instant": False,
            "title": "Weekly Standup",
            "scheduled_at": future_ist.isoformat(),
            "duration_minutes": 30,
            "host_name": "Parv",
        },
    )
    resp2 = api_client.post(
        "/api/meetings",
        json={
            "is_instant": True,
            "title": "Ad-hoc Room",
            "host_name": "Guest Host",
        },
    )

    assert resp1.status_code == 201
    assert resp2.status_code == 201
    d1 = resp1.json()
    d2 = resp2.json()

    assert d1["status"] == "scheduled"
    assert d1["started_at"] is None
    assert d1["meeting_code"] != d2["meeting_code"]
    parsed_scheduled = datetime.fromisoformat(d1["scheduled_at"])
    assert parsed_scheduled.tzinfo == timezone.utc
    assert parsed_scheduled == expected_utc


@pytest.mark.parametrize(
    "payload",
    [
        {"is_instant": True, "title": "   ", "host_name": "Parv"},
        {"is_instant": True, "title": "Valid Title", "host_name": "   "},
        {"is_instant": False, "title": "Missing Date", "host_name": "Parv"},
        {
            "is_instant": False,
            "title": "Past Date",
            "scheduled_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(),
            "host_name": "Parv",
        },
        {
            "is_instant": True,
            "title": "Bad Duration",
            "duration_minutes": 0,
            "host_name": "Parv",
        },
        {
            "is_instant": True,
            "title": "Protected Field Injection",
            "host_name": "Parv",
            "status": "ended",
        },
        {
            "is_instant": True,
            "title": "Hash Injection",
            "host_name": "Parv",
            "host_token_hash": "a" * 64,
        },
    ],
)
def test_create_meeting_rejects_invalid_and_protected_fields(
    api_client: TestClient,
    db_session: Session,
    payload: dict,
) -> None:
    resp = api_client.post("/api/meetings", json=payload)
    assert resp.status_code == 422
    assert db_session.query(Meeting).count() == 0


def test_list_meetings_filters_and_orders_upcoming_and_recent(
    api_client: TestClient,
    db_session: Session,
) -> None:
    now = datetime.now(timezone.utc)
    token_hash = hash_host_token(generate_host_token())

    soon = Meeting(
        meeting_code="111-111-1111",
        title="Soonest Scheduled",
        scheduled_at=now + timedelta(hours=1),
        status=MeetingStatus.SCHEDULED.value,
        host_name="Host",
        host_token_hash=token_hash,
    )
    later = Meeting(
        meeting_code="222-222-2222",
        title="Later Scheduled",
        scheduled_at=now + timedelta(hours=5),
        status=MeetingStatus.SCHEDULED.value,
        host_name="Host",
        host_token_hash=token_hash,
    )
    active_now = Meeting(
        meeting_code="333-333-3333",
        title="Active Instant",
        scheduled_at=now - timedelta(minutes=10),
        started_at=now - timedelta(minutes=10),
        status=MeetingStatus.ACTIVE.value,
        host_name="Host",
        host_token_hash=token_hash,
    )
    ended_older = Meeting(
        meeting_code="444-444-4444",
        title="Ended Earlier",
        scheduled_at=now - timedelta(days=2),
        started_at=now - timedelta(days=2),
        ended_at=now - timedelta(days=2) + timedelta(minutes=30),
        status=MeetingStatus.ENDED.value,
        host_name="Host",
        host_token_hash=token_hash,
    )
    ended_newer = Meeting(
        meeting_code="555-555-5555",
        title="Ended Recently",
        scheduled_at=now - timedelta(hours=2),
        started_at=now - timedelta(hours=2),
        ended_at=now - timedelta(hours=1),
        status=MeetingStatus.ENDED.value,
        host_name="Host",
        host_token_hash=token_hash,
    )
    db_session.add_all([later, ended_older, soon, active_now, ended_newer])
    db_session.commit()

    all_resp = api_client.get("/api/meetings")
    assert all_resp.status_code == 200
    all_data = all_resp.json()
    assert [m["meeting_code"] for m in all_data["upcoming"]] == [
        "111-111-1111",
        "222-222-2222",
    ]
    assert [m["meeting_code"] for m in all_data["recent"]] == [
        "333-333-3333",
        "555-555-5555",
        "444-444-4444",
    ]
    for item in all_data["upcoming"] + all_data["recent"]:
        _assert_no_token_leak(item)

    up_resp = api_client.get("/api/meetings?category=upcoming")
    assert up_resp.status_code == 200
    assert len(up_resp.json()["upcoming"]) == 2
    assert up_resp.json()["recent"] == []

    rec_resp = api_client.get("/api/meetings?category=recent")
    assert rec_resp.status_code == 200
    assert rec_resp.json()["upcoming"] == []
    assert len(rec_resp.json()["recent"]) == 3

    bad_cat = api_client.get("/api/meetings?category=archived")
    assert bad_cat.status_code == 422


def test_get_meeting_supports_normalized_code_and_returns_404_when_missing(
    api_client: TestClient,
) -> None:
    created = api_client.post(
        "/api/meetings",
        json={
            "is_instant": False,
            "title": "Lookup Check",
            "scheduled_at": _future_iso(4),
            "host_name": "Parv",
        },
    ).json()
    raw_digits = created["meeting_code"].replace("-", "")

    resp_formatted = api_client.get(f"/api/meetings/{created['meeting_code']}")
    resp_unformatted = api_client.get(f"/api/meetings/{raw_digits}")
    resp_spaced = api_client.get(
        f"/api/meetings/{raw_digits[:3]} {raw_digits[3:6]} {raw_digits[6:]}"
    )

    for resp in (resp_formatted, resp_unformatted, resp_spaced):
        assert resp.status_code == 200
        body = resp.json()
        assert body["meeting_code"] == created["meeting_code"]
        assert body["participants"] == []
        _assert_no_token_leak(body)

    missing = api_client.get("/api/meetings/999-999-9999")
    assert missing.status_code == 404


def test_join_meeting_creates_participant_and_validates_state(
    api_client: TestClient,
    db_session: Session,
) -> None:
    created = api_client.post(
        "/api/meetings",
        json={
            "is_instant": False,
            "title": "Join Workflow",
            "scheduled_at": _future_iso(2),
            "host_name": "Host User",
        },
    ).json()
    code = created["meeting_code"]
    host_token = created["host_token"]

    # Bad display name -> 422 and no participant
    bad_name = api_client.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "   "},
    )
    assert bad_name.status_code == 422
    assert db_session.query(Participant).count() == 0

    # Wrong host token on join -> 403 and no participant
    bad_host = api_client.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Imposter"},
        headers={"X-Host-Token": "wrong-token"},
    )
    assert bad_host.status_code == 403
    assert db_session.query(Participant).count() == 0

    # Valid host join -> host role and activates scheduled meeting
    host_join = api_client.post(
        f"/api/meetings/{code.replace('-', '')}/join",
        json={"display_name": "  Host User  "},
        headers={"X-Host-Token": host_token},
    )
    assert host_join.status_code == 200
    host_data = host_join.json()
    assert host_data["role"] == "host"
    assert host_data["display_name"] == "Host User"
    assert len(host_data["participant_token"]) >= 32

    # Valid guest join -> participant role + hashed participant token persisted
    guest_join = api_client.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "  Alex Rivera  "},
    )
    assert guest_join.status_code == 200
    guest_data = guest_join.json()
    assert guest_data["role"] == "participant"
    assert guest_data["display_name"] == "Alex Rivera"
    assert guest_data["meeting_code"] == code
    assert len(guest_data["participant_token"]) >= 32
    assert db_session.query(Participant).count() == 2

    guest_row = db_session.query(Participant).filter_by(id=guest_data["participant_id"]).one()
    assert guest_row.participant_token_hash == hash_host_token(guest_data["participant_token"])
    assert guest_row.participant_token_hash != guest_data["participant_token"]
    assert guest_row.participant_token_expires_at is not None
    assert guest_data["participant_token"] not in repr(guest_row)
    assert guest_row.participant_token_hash not in repr(guest_row)

    # Details endpoint reflects participants without leaking token
    detail = api_client.get(f"/api/meetings/{code}").json()
    assert len(detail["participants"]) == 2
    _assert_no_token_leak(detail)

    # Missing meeting -> 404
    missing_join = api_client.post(
        "/api/meetings/000-000-0000/join",
        json={"display_name": "Alex"},
    )
    assert missing_join.status_code == 404

    # End meeting and verify joining ended meeting is rejected (400)
    end_resp = api_client.post(
        f"/api/meetings/{code}/end",
        headers={"X-Host-Token": host_token},
    )
    assert end_resp.status_code == 200

    join_ended = api_client.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Late Guest"},
    )
    assert join_ended.status_code == 400
    assert db_session.query(Participant).count() == 2


def test_host_token_protection_for_end_and_update(
    api_client: TestClient,
    db_session: Session,
) -> None:
    created = api_client.post(
        "/api/meetings",
        json={
            "is_instant": False,
            "title": "Protected Meeting",
            "description": "Initial agenda",
            "scheduled_at": _future_iso(3),
            "duration_minutes": 30,
            "host_name": "Parv",
        },
    ).json()
    code = created["meeting_code"]
    host_token = created["host_token"]

    # Missing or invalid token -> 403
    assert (
        api_client.patch(f"/api/meetings/{code}", json={"title": "Hacked"}).status_code
        == 403
    )
    assert (
        api_client.patch(
            f"/api/meetings/{code}",
            json={"title": "Hacked"},
            headers={"X-Host-Token": "invalid"},
        ).status_code
        == 403
    )
    assert api_client.post(f"/api/meetings/{code}/end").status_code == 403
    assert (
        api_client.post(
            f"/api/meetings/{code}/end",
            headers={"X-Host-Token": "invalid"},
        ).status_code
        == 403
    )

    # Nonexistent meeting with or without token -> 404
    assert (
        api_client.patch(
            "/api/meetings/999-999-9999",
            json={"title": "Missing"},
        ).status_code
        == 404
    )
    assert (
        api_client.patch(
            "/api/meetings/999-999-9999",
            json={"title": "Missing"},
            headers={"X-Host-Token": host_token},
        ).status_code
        == 404
    )
    assert api_client.post("/api/meetings/999-999-9999/end").status_code == 404
    assert (
        api_client.post(
            "/api/meetings/999-999-9999/end",
            headers={"X-Host-Token": host_token},
        ).status_code
        == 404
    )

    # Invalid update payloads -> 422
    assert (
        api_client.patch(
            f"/api/meetings/{code}",
            json={},
            headers={"X-Host-Token": host_token},
        ).status_code
        == 422
    )
    assert (
        api_client.patch(
            f"/api/meetings/{code}",
            json={"duration_minutes": -5},
            headers={"X-Host-Token": host_token},
        ).status_code
        == 422
    )
    assert (
        api_client.patch(
            f"/api/meetings/{code}",
            json={"scheduled_at": (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()},
            headers={"X-Host-Token": host_token},
        ).status_code
        == 422
    )
    assert (
        api_client.patch(
            f"/api/meetings/{code}",
            json={"status": "ended"},
            headers={"X-Host-Token": host_token},
        ).status_code
        == 422
    )

    # Valid partial update -> 200
    new_time = _future_iso(6)
    patch_resp = api_client.patch(
        f"/api/meetings/{code}",
        json={
            "title": "Updated Protected Meeting",
            "duration_minutes": 60,
            "scheduled_at": new_time,
        },
        headers={"X-Host-Token": host_token},
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["title"] == "Updated Protected Meeting"
    assert patched["description"] == "Initial agenda"
    assert patched["duration_minutes"] == 60
    _assert_no_token_leak(patched)

    # End meeting -> 200; ending again -> 400; patching ended -> 400
    end_resp = api_client.post(
        f"/api/meetings/{code}/end",
        headers={"X-Host-Token": host_token},
    )
    assert end_resp.status_code == 200
    ended = end_resp.json()
    assert ended["status"] == "ended"
    assert ended["ended_at"] is not None
    assert datetime.fromisoformat(ended["ended_at"]).tzinfo == timezone.utc
    _assert_no_token_leak(ended)

    end_again = api_client.post(
        f"/api/meetings/{code}/end",
        headers={"X-Host-Token": host_token},
    )
    assert end_again.status_code == 400

    patch_ended = api_client.patch(
        f"/api/meetings/{code}",
        json={"title": "Too Late"},
        headers={"X-Host-Token": host_token},
    )
    assert patch_ended.status_code == 400

    # Verify DB state persisted cleanly
    db_meeting = db_session.query(Meeting).filter_by(meeting_code=code).one()
    assert db_meeting.status == "ended"
    assert db_meeting.ended_at is not None


def test_patch_null_duration_rejected_and_null_description_clears(
    api_client: TestClient,
) -> None:
    created = api_client.post(
        "/api/meetings",
        json={
            "is_instant": False,
            "title": "Nullable Field Test",
            "description": "Will be cleared",
            "scheduled_at": _future_iso(4),
            "duration_minutes": 45,
            "host_name": "Parv",
        },
    ).json()
    code = created["meeting_code"]
    token = created["host_token"]

    null_duration = api_client.patch(
        f"/api/meetings/{code}",
        json={"duration_minutes": None},
        headers={"X-Host-Token": token},
    )
    assert null_duration.status_code == 422

    clear_desc = api_client.patch(
        f"/api/meetings/{code}",
        json={"description": None},
        headers={"X-Host-Token": token},
    )
    assert clear_desc.status_code == 200
    body = clear_desc.json()
    assert body["description"] is None
    assert body["duration_minutes"] == 45
    _assert_no_token_leak(body)


def test_cannot_update_active_meeting(api_client: TestClient) -> None:
    created = api_client.post(
        "/api/meetings",
        json={"is_instant": True, "title": "Active Now", "host_name": "Parv"},
    ).json()

    resp = api_client.patch(
        f"/api/meetings/{created['meeting_code']}",
        json={"title": "Cannot Edit Active"},
        headers={"X-Host-Token": created["host_token"]},
    )
    assert resp.status_code == 400


def test_openapi_docs_and_schema_expose_meetings_endpoints(
    api_client: TestClient,
) -> None:
    docs_resp = api_client.get("/docs")
    assert docs_resp.status_code == 200

    openapi_resp = api_client.get("/openapi.json")
    assert openapi_resp.status_code == 200
    paths = openapi_resp.json()["paths"]

    assert "/api/health" in paths
    assert "/api/meetings" in paths
    assert "post" in paths["/api/meetings"]
    assert "get" in paths["/api/meetings"]
    assert "/api/meetings/{code}" in paths
    assert "get" in paths["/api/meetings/{code}"]
    assert "patch" in paths["/api/meetings/{code}"]
    assert "/api/meetings/{code}/join" in paths
    assert "/api/meetings/{code}/end" in paths
