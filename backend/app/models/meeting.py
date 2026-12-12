"""SQLAlchemy ORM models for meetings and participants."""

from datetime import datetime, timezone
from enum import StrEnum
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, Dialect, ForeignKey, Integer, String, Text, TypeDecorator
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utc_now() -> datetime:
    """Return the current timezone-aware UTC timestamp."""
    return datetime.now(timezone.utc)


class UTCDateTime(TypeDecorator[datetime]):
    """Normalize stored timestamps to UTC and return timezone-aware UTC datetimes."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(
        self,
        value: datetime | None,
        dialect: Dialect,
    ) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)

    def process_result_value(
        self,
        value: datetime | None,
        dialect: Dialect,
    ) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc)


class MeetingStatus(StrEnum):
    """Allowed lifecycle states for a meeting."""

    SCHEDULED = "scheduled"
    ACTIVE = "active"
    ENDED = "ended"


class ParticipantRole(StrEnum):
    """Allowed roles for a meeting participant."""

    HOST = "host"
    PARTICIPANT = "participant"


class Meeting(Base):
    """Persistent meeting record storing schedule metadata and hashed host token."""

    __tablename__ = "meetings"
    __table_args__ = (
        CheckConstraint(
            "status IN ('scheduled', 'active', 'ended')",
            name="ck_meetings_status",
        ),
        CheckConstraint(
            "duration_minutes > 0",
            name="ck_meetings_duration_positive",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    meeting_code: Mapped[str] = mapped_column(
        String(12),
        unique=True,
        index=True,
        nullable=False,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    scheduled_at: Mapped[datetime] = mapped_column(
        UTCDateTime,
        nullable=False,
        index=True,
    )
    duration_minutes: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=30,
    )
    status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=MeetingStatus.SCHEDULED.value,
        index=True,
    )
    host_name: Mapped[str] = mapped_column(String(100), nullable=False)
    host_token_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime,
        nullable=False,
        default=utc_now,
    )
    started_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime,
        nullable=True,
    )
    ended_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime,
        nullable=True,
    )

    participants: Mapped[list["Participant"]] = relationship(
        back_populates="meeting",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    def to_public_dict(self) -> dict[str, Any]:
        """Serialize public meeting fields via an explicit allowlist excluding host_token_hash."""
        return {
            "id": self.id,
            "meeting_code": self.meeting_code,
            "title": self.title,
            "description": self.description,
            "scheduled_at": self.scheduled_at,
            "duration_minutes": self.duration_minutes,
            "status": self.status,
            "host_name": self.host_name,
            "created_at": self.created_at,
            "started_at": self.started_at,
            "ended_at": self.ended_at,
        }

    def __repr__(self) -> str:
        return (
            f"<Meeting id={self.id!r} meeting_code={self.meeting_code!r} "
            f"status={self.status!r} host_token_hash='[REDACTED]'>"
        )


class Participant(Base):
    """Persistent participant attendance record linked to a meeting."""

    __tablename__ = "participants"
    __table_args__ = (
        CheckConstraint(
            "role IN ('host', 'participant')",
            name="ck_participants_role",
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    meeting_id: Mapped[int] = mapped_column(
        ForeignKey("meetings.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    display_name: Mapped[str] = mapped_column(String(100), nullable=False)
    role: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=ParticipantRole.PARTICIPANT.value,
    )
    joined_at: Mapped[datetime] = mapped_column(
        UTCDateTime,
        nullable=False,
        default=utc_now,
    )
    left_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime,
        nullable=True,
    )
    participant_token_hash: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
    )
    participant_token_expires_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime,
        nullable=True,
    )

    meeting: Mapped["Meeting"] = relationship(back_populates="participants")

    def __repr__(self) -> str:
        return (
            f"<Participant id={self.id!r} meeting_id={self.meeting_id!r} "
            f"role={self.role!r} participant_token_hash='[REDACTED]'>"
        )
