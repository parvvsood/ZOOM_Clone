"""Business logic for creating, querying, updating, joining, and ending meetings."""

import re
import secrets
from datetime import timedelta

from fastapi import HTTPException, status
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.orm import Session, selectinload

from app.core.security import generate_host_token, hash_host_token, verify_host_token
from app.models.meeting import (
    Meeting,
    MeetingStatus,
    Participant,
    ParticipantRole,
    utc_now,
)
from app.schemas.meeting import (
    MeetingCategory,
    MeetingCreate,
    MeetingJoinRequest,
    MeetingUpdate,
)

MAX_CODE_GENERATION_ATTEMPTS = 25


def normalize_meeting_code(raw_code: str) -> str:
    """Normalize meeting codes to XXX-XXX-XXXX when 10 digits are present."""
    stripped = raw_code.strip()
    compact = re.sub(r"[\s-]+", "", stripped)
    if len(compact) == 10 and compact.isdigit():
        return f"{compact[:3]}-{compact[3:6]}-{compact[6:10]}"
    return stripped.upper()


def generate_unique_meeting_code(db: Session) -> str:
    """Generate a unique XXX-XXX-XXXX meeting code checked against the database."""
    for _ in range(MAX_CODE_GENERATION_ATTEMPTS):
        part1 = secrets.randbelow(900) + 100
        part2 = secrets.randbelow(1000)
        part3 = secrets.randbelow(10000)
        candidate = f"{part1:03d}-{part2:03d}-{part3:04d}"

        existing_id = db.scalar(
            select(Meeting.id).where(Meeting.meeting_code == candidate)
        )
        if existing_id is None:
            return candidate

    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail="Unable to allocate a unique meeting code. Please try again.",
    )


def create_meeting(db: Session, payload: MeetingCreate) -> tuple[Meeting, str]:
    """Create an instant or scheduled meeting and return the ORM model + one-time token."""
    now = utc_now()
    raw_token = generate_host_token()
    token_hash = hash_host_token(raw_token)
    meeting_code = generate_unique_meeting_code(db)

    if payload.is_instant:
        meeting_status = MeetingStatus.ACTIVE.value
        scheduled_at = now
        started_at = now
    else:
        meeting_status = MeetingStatus.SCHEDULED.value
        assert payload.scheduled_at is not None
        scheduled_at = payload.scheduled_at
        started_at = None

    meeting = Meeting(
        meeting_code=meeting_code,
        title=payload.title,
        description=payload.description,
        scheduled_at=scheduled_at,
        duration_minutes=payload.duration_minutes,
        status=meeting_status,
        host_name=payload.host_name,
        host_token_hash=token_hash,
        started_at=started_at,
    )
    db.add(meeting)
    db.commit()
    db.refresh(meeting)
    return meeting, raw_token


def list_meetings(
    db: Session,
    category: MeetingCategory | None = None,
) -> tuple[list[Meeting], list[Meeting]]:
    """Query upcoming and/or recent meetings directly via SQL."""
    now = utc_now()
    upcoming: list[Meeting] = []
    recent: list[Meeting] = []

    if category in (None, MeetingCategory.UPCOMING):
        upcoming_stmt = (
            select(Meeting)
            .where(
                Meeting.status == MeetingStatus.SCHEDULED.value,
                Meeting.scheduled_at >= now,
            )
            .order_by(Meeting.scheduled_at.asc(), Meeting.id.asc())
        )
        upcoming = list(db.scalars(upcoming_stmt).all())

    if category in (None, MeetingCategory.RECENT):
        recent_activity_ts = func.coalesce(
            Meeting.ended_at,
            Meeting.started_at,
            Meeting.scheduled_at,
        )
        recent_stmt = (
            select(Meeting)
            .where(
                or_(
                    Meeting.status.in_(
                        [MeetingStatus.ACTIVE.value, MeetingStatus.ENDED.value]
                    ),
                    and_(
                        Meeting.status == MeetingStatus.SCHEDULED.value,
                        Meeting.scheduled_at < now,
                    ),
                )
            )
            .order_by(recent_activity_ts.desc(), Meeting.id.desc())
        )
        recent = list(db.scalars(recent_stmt).all())

    return upcoming, recent


def get_meeting_by_code(
    db: Session,
    raw_code: str,
    *,
    include_participants: bool = False,
) -> Meeting:
    """Lookup a meeting by normalized code or raise HTTP 404."""
    normalized = normalize_meeting_code(raw_code)
    stmt = select(Meeting).where(Meeting.meeting_code == normalized)
    if include_participants:
        stmt = stmt.options(selectinload(Meeting.participants))

    meeting = db.scalar(stmt)
    if meeting is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Meeting '{normalized}' was not found.",
        )
    return meeting


def _require_verified_host(
    db: Session,
    raw_code: str,
    host_token: str | None,
) -> Meeting:
    """Ensure the meeting exists and a valid X-Host-Token is supplied."""
    meeting = get_meeting_by_code(db, raw_code)
    if not host_token or not host_token.strip():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Missing host authorization token.",
        )

    if not verify_host_token(host_token.strip(), meeting.host_token_hash):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid host authorization token.",
        )
    return meeting


def join_meeting(
    db: Session,
    raw_code: str,
    payload: MeetingJoinRequest,
    host_token: str | None = None,
) -> tuple[Meeting, Participant, str]:
    """Validate meeting availability, register participant, and issue WS token."""
    meeting = get_meeting_by_code(db, raw_code)

    if meeting.status == MeetingStatus.ENDED.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot join a meeting that has already ended.",
        )

    now = utc_now()
    role = ParticipantRole.PARTICIPANT.value
    if host_token is not None:
        if not host_token.strip() or not verify_host_token(
            host_token.strip(), meeting.host_token_hash
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Invalid host authorization token.",
            )
        role = ParticipantRole.HOST.value
        if meeting.status == MeetingStatus.SCHEDULED.value:
            meeting.status = MeetingStatus.ACTIVE.value
            meeting.started_at = now

    raw_participant_token = generate_host_token()
    token_ttl = max(
        timedelta(hours=12),
        timedelta(minutes=meeting.duration_minutes * 2),
    )

    participant = Participant(
        meeting_id=meeting.id,
        display_name=payload.display_name,
        role=role,
        joined_at=now,
        participant_token_hash=hash_host_token(raw_participant_token),
        participant_token_expires_at=now + token_ttl,
    )
    db.add(participant)
    db.commit()
    db.refresh(participant)
    db.refresh(meeting)
    return meeting, participant, raw_participant_token


def finalize_ended_meeting(db: Session, meeting: Meeting) -> Meeting:
    """Persist ended status, ended_at timestamp, and close active participant rows."""
    if meeting.status == MeetingStatus.ENDED.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Meeting has already ended.",
        )

    now = utc_now()
    meeting.status = MeetingStatus.ENDED.value
    meeting.ended_at = now

    db.execute(
        update(Participant)
        .where(Participant.meeting_id == meeting.id)
        .values(
            left_at=func.coalesce(Participant.left_at, now),
            participant_token_hash=None,
            participant_token_expires_at=now,
        )
    )

    db.commit()
    db.refresh(meeting)
    return meeting


def mark_participant_left(
    db: Session,
    meeting_id: int,
    participant_id: int,
) -> None:
    """Set left_at and revoke the participant connection token on removal."""
    now = utc_now()
    db.execute(
        update(Participant)
        .where(
            Participant.id == participant_id,
            Participant.meeting_id == meeting_id,
        )
        .values(
            left_at=func.coalesce(Participant.left_at, now),
            participant_token_hash=None,
            participant_token_expires_at=now,
        )
    )
    db.commit()


def end_meeting(
    db: Session,
    raw_code: str,
    host_token: str | None,
) -> Meeting:
    """End an active or scheduled meeting when authorized by the host token."""
    meeting = _require_verified_host(db, raw_code, host_token)
    return finalize_ended_meeting(db, meeting)


def update_meeting(
    db: Session,
    raw_code: str,
    payload: MeetingUpdate,
    host_token: str | None,
) -> Meeting:
    """Update editable fields on a scheduled meeting when authorized by the host token."""
    meeting = _require_verified_host(db, raw_code, host_token)

    if meeting.status != MeetingStatus.SCHEDULED.value:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only scheduled meetings can be updated.",
        )

    fields_to_update = payload.model_fields_set
    if "title" in fields_to_update and payload.title is not None:
        meeting.title = payload.title
    if "description" in fields_to_update:
        meeting.description = payload.description
    if "scheduled_at" in fields_to_update and payload.scheduled_at is not None:
        meeting.scheduled_at = payload.scheduled_at
    if "duration_minutes" in fields_to_update and payload.duration_minutes is not None:
        meeting.duration_minutes = payload.duration_minutes

    db.commit()
    db.refresh(meeting)
    return meeting
