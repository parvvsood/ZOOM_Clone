"""Pydantic v2 request and response schemas for meeting REST endpoints."""

from datetime import datetime, timezone
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.models.meeting import MeetingStatus, ParticipantRole


def _validate_required_text(
    value: str,
    field_label: str,
    min_len: int,
    max_len: int,
) -> str:
    """Trim required text and enforce non-empty length boundaries."""
    stripped = value.strip()
    if not stripped:
        raise ValueError(f"{field_label} cannot be empty or whitespace only.")
    if len(stripped) < min_len:
        raise ValueError(f"{field_label} must be at least {min_len} characters.")
    if len(stripped) > max_len:
        raise ValueError(f"{field_label} must be {max_len} characters or fewer.")
    return stripped


def _normalize_optional_description(value: str | None) -> str | None:
    """Trim optional description text and convert blank strings to None."""
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    if len(stripped) > 500:
        raise ValueError("description must be 500 characters or fewer.")
    return stripped


def _normalize_to_utc(value: datetime) -> datetime:
    """Normalize naive or offset-aware datetimes into timezone-aware UTC."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


class MeetingCategory(StrEnum):
    """Supported category filters for listing meetings."""

    UPCOMING = "upcoming"
    RECENT = "recent"


class ErrorResponse(BaseModel):
    """Standard API error payload."""

    detail: str = Field(..., description="Human-readable error description.")


class MeetingCreate(BaseModel):
    """Request payload for creating an instant or scheduled meeting."""

    model_config = ConfigDict(extra="forbid")

    is_instant: bool = Field(
        default=False,
        description="Whether to start an active instant meeting immediately.",
    )
    title: str = Field(
        ...,
        description="Meeting title (2–200 characters).",
        examples=["Architecture Sync"],
    )
    description: str | None = Field(
        default=None,
        description="Optional agenda or notes (up to 500 characters).",
    )
    scheduled_at: datetime | None = Field(
        default=None,
        description="Scheduled start time (UTC or offset-aware ISO-8601). Required when is_instant is false.",
    )
    duration_minutes: int = Field(
        default=30,
        gt=0,
        le=480,
        description="Planned duration in minutes (1–480).",
    )
    host_name: str = Field(
        ...,
        description="Display name of the meeting host (2–50 characters).",
        examples=["Parv Sood"],
    )

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str) -> str:
        return _validate_required_text(value, "title", 2, 200)

    @field_validator("host_name")
    @classmethod
    def validate_host_name(cls, value: str) -> str:
        return _validate_required_text(value, "host_name", 2, 50)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        return _normalize_optional_description(value)

    @field_validator("scheduled_at")
    @classmethod
    def validate_scheduled_at_utc(cls, value: datetime | None) -> datetime | None:
        if value is None:
            return None
        return _normalize_to_utc(value)

    @model_validator(mode="after")
    def validate_schedule_requirements(self) -> "MeetingCreate":
        if not self.is_instant:
            if self.scheduled_at is None:
                raise ValueError(
                    "scheduled_at is required when is_instant is false."
                )
            if self.scheduled_at <= datetime.now(timezone.utc):
                raise ValueError(
                    "scheduled_at must be in the future for scheduled meetings."
                )
        return self


class MeetingUpdate(BaseModel):
    """Partial update payload for modifying a scheduled meeting."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(
        default=None,
        description="Updated meeting title (2–200 characters).",
    )
    description: str | None = Field(
        default=None,
        description="Updated meeting description (up to 500 characters, or null to clear).",
    )
    scheduled_at: datetime | None = Field(
        default=None,
        description="Updated future start time (UTC or offset-aware ISO-8601).",
    )
    duration_minutes: int | None = Field(
        default=None,
        gt=0,
        le=480,
        description="Updated duration in minutes (1–480).",
    )

    @field_validator("title")
    @classmethod
    def validate_title(cls, value: str | None) -> str | None:
        if value is None:
            raise ValueError("title cannot be null.")
        return _validate_required_text(value, "title", 2, 200)

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        return _normalize_optional_description(value)

    @field_validator("scheduled_at")
    @classmethod
    def validate_scheduled_at(cls, value: datetime | None) -> datetime | None:
        if value is None:
            raise ValueError("scheduled_at cannot be null.")
        normalized = _normalize_to_utc(value)
        if normalized <= datetime.now(timezone.utc):
            raise ValueError("scheduled_at must be in the future.")
        return normalized

    @field_validator("duration_minutes")
    @classmethod
    def validate_duration_minutes(cls, value: int | None) -> int | None:
        if value is None:
            raise ValueError("duration_minutes cannot be null.")
        return value

    @model_validator(mode="after")
    def validate_non_empty_patch(self) -> "MeetingUpdate":
        if not self.model_fields_set:
            raise ValueError("At least one updatable field must be provided.")
        return self


class MeetingJoinRequest(BaseModel):
    """Request payload for joining a meeting as a participant."""

    model_config = ConfigDict(extra="forbid")

    display_name: str = Field(
        ...,
        description="Participant display name (2–50 characters).",
        examples=["Alex Rivera"],
    )

    @field_validator("display_name")
    @classmethod
    def validate_display_name(cls, value: str) -> str:
        return _validate_required_text(value, "display_name", 2, 50)


class ParticipantResponse(BaseModel):
    """Public participant record serialized without internal secrets."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    meeting_id: int
    display_name: str
    role: ParticipantRole
    joined_at: datetime
    left_at: datetime | None = None


class MeetingJoinResponse(BaseModel):
    """Response returned when a participant joins a meeting."""

    participant_id: int
    meeting_code: str
    display_name: str
    role: ParticipantRole
    joined_at: datetime
    participant_token: str = Field(
        ...,
        description="One-time connection token required to authenticate WebSocket room signaling.",
    )


class MeetingPublicResponse(BaseModel):
    """Public meeting metadata excluding any host token or token hash."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    meeting_code: str
    title: str
    description: str | None = None
    scheduled_at: datetime
    duration_minutes: int
    status: MeetingStatus
    host_name: str
    created_at: datetime
    started_at: datetime | None = None
    ended_at: datetime | None = None


class MeetingDetailResponse(MeetingPublicResponse):
    """Public meeting details including registered participants."""

    participants: list[ParticipantResponse] = Field(default_factory=list)


class MeetingCreateResponse(MeetingPublicResponse):
    """Meeting creation response containing the one-time raw host token."""

    host_token: str = Field(
        ...,
        description="One-time secret token for host-protected operations via X-Host-Token.",
    )


class MeetingListResponse(BaseModel):
    """Structured meeting list grouped into upcoming and recent activity."""

    upcoming: list[MeetingPublicResponse] = Field(default_factory=list)
    recent: list[MeetingPublicResponse] = Field(default_factory=list)
