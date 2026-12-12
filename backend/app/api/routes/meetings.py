"""Meeting REST API endpoints."""

from typing import Annotated

from fastapi import APIRouter, Depends, Header, Path, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.models.meeting import ParticipantRole
from app.schemas.meeting import (
    ErrorResponse,
    MeetingCategory,
    MeetingCreate,
    MeetingCreateResponse,
    MeetingDetailResponse,
    MeetingJoinRequest,
    MeetingJoinResponse,
    MeetingListResponse,
    MeetingPublicResponse,
    MeetingUpdate,
)
from app.services import meeting_service

router = APIRouter(prefix="/api/meetings", tags=["meetings"])

HOST_TOKEN_HEADER_DESC = (
    "One-time host secret token issued at meeting creation, verified against the stored SHA-256 hash."
)


@router.post(
    "",
    response_model=MeetingCreateResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create an instant or scheduled meeting",
    description=(
        "Creates a new meeting with a unique XXX-XXX-XXXX code. "
        "Returns the raw host_token once; only its SHA-256 hash is persisted."
    ),
    responses={
        422: {"model": ErrorResponse, "description": "Validation error"},
    },
)
def create_meeting_endpoint(
    payload: MeetingCreate,
    db: Annotated[Session, Depends(get_db)],
) -> MeetingCreateResponse:
    meeting, raw_token = meeting_service.create_meeting(db, payload)
    public_data = meeting.to_public_dict()
    return MeetingCreateResponse(**public_data, host_token=raw_token)


@router.get(
    "",
    response_model=MeetingListResponse,
    status_code=status.HTTP_200_OK,
    summary="List upcoming and recent meetings",
    description=(
        "Returns meetings grouped into upcoming (future scheduled) and recent "
        "(active, ended, or past-due) lists. Optionally filter by category."
    ),
    responses={
        422: {"model": ErrorResponse, "description": "Invalid category value"},
    },
)
def list_meetings_endpoint(
    db: Annotated[Session, Depends(get_db)],
    category: Annotated[
        MeetingCategory | None,
        Query(description="Optional filter: 'upcoming' or 'recent'."),
    ] = None,
) -> MeetingListResponse:
    upcoming, recent = meeting_service.list_meetings(db, category=category)
    return MeetingListResponse(
        upcoming=[MeetingPublicResponse.model_validate(m) for m in upcoming],
        recent=[MeetingPublicResponse.model_validate(m) for m in recent],
    )


@router.get(
    "/{code}",
    response_model=MeetingDetailResponse,
    status_code=status.HTTP_200_OK,
    summary="Get public meeting details",
    description=(
        "Looks up a meeting using a normalized XXX-XXX-XXXX meeting code and "
        "returns public metadata and participant records without any host token."
    ),
    responses={
        404: {"model": ErrorResponse, "description": "Meeting not found"},
    },
)
def get_meeting_endpoint(
    code: Annotated[
        str,
        Path(description="Meeting code (e.g. 123-456-7890 or 1234567890)."),
    ],
    db: Annotated[Session, Depends(get_db)],
) -> MeetingDetailResponse:
    meeting = meeting_service.get_meeting_by_code(
        db, code, include_participants=True
    )
    return MeetingDetailResponse.model_validate(meeting)


@router.post(
    "/{code}/join",
    response_model=MeetingJoinResponse,
    status_code=status.HTTP_200_OK,
    summary="Join a meeting",
    description=(
        "Validates display_name and meeting status (ended meetings rejected), "
        "and registers a Participant row. Pass X-Host-Token to join with host role."
    ),
    responses={
        400: {"model": ErrorResponse, "description": "Meeting has already ended"},
        403: {"model": ErrorResponse, "description": "Invalid host token"},
        404: {"model": ErrorResponse, "description": "Meeting not found"},
        422: {"model": ErrorResponse, "description": "Validation error"},
    },
)
def join_meeting_endpoint(
    code: Annotated[
        str,
        Path(description="Meeting code (e.g. 123-456-7890 or 1234567890)."),
    ],
    payload: MeetingJoinRequest,
    db: Annotated[Session, Depends(get_db)],
    x_host_token: Annotated[
        str | None,
        Header(alias="X-Host-Token", description=HOST_TOKEN_HEADER_DESC),
    ] = None,
) -> MeetingJoinResponse:
    meeting, participant, participant_token = meeting_service.join_meeting(
        db, code, payload, host_token=x_host_token
    )
    return MeetingJoinResponse(
        participant_id=participant.id,
        meeting_code=meeting.meeting_code,
        display_name=participant.display_name,
        role=ParticipantRole(participant.role),
        joined_at=participant.joined_at,
        participant_token=participant_token,
    )


@router.post(
    "/{code}/end",
    response_model=MeetingPublicResponse,
    status_code=status.HTTP_200_OK,
    summary="End a meeting",
    description=(
        "Marks a meeting as ended and records ended_at in UTC. "
        "Requires a valid X-Host-Token header."
    ),
    responses={
        400: {"model": ErrorResponse, "description": "Meeting has already ended"},
        403: {"model": ErrorResponse, "description": "Missing or invalid host token"},
        404: {"model": ErrorResponse, "description": "Meeting not found"},
    },
)
def end_meeting_endpoint(
    code: Annotated[
        str,
        Path(description="Meeting code (e.g. 123-456-7890 or 1234567890)."),
    ],
    db: Annotated[Session, Depends(get_db)],
    x_host_token: Annotated[
        str | None,
        Header(alias="X-Host-Token", description=HOST_TOKEN_HEADER_DESC),
    ] = None,
) -> MeetingPublicResponse:
    meeting = meeting_service.end_meeting(db, code, host_token=x_host_token)
    return MeetingPublicResponse.model_validate(meeting)


@router.patch(
    "/{code}",
    response_model=MeetingPublicResponse,
    status_code=status.HTTP_200_OK,
    summary="Update a scheduled meeting",
    description=(
        "Updates title, description, scheduled_at, or duration_minutes on a scheduled meeting. "
        "Requires a valid X-Host-Token header."
    ),
    responses={
        400: {
            "model": ErrorResponse,
            "description": "Only scheduled meetings can be updated",
        },
        403: {"model": ErrorResponse, "description": "Missing or invalid host token"},
        404: {"model": ErrorResponse, "description": "Meeting not found"},
        422: {"model": ErrorResponse, "description": "Validation error"},
    },
)
def update_meeting_endpoint(
    code: Annotated[
        str,
        Path(description="Meeting code (e.g. 123-456-7890 or 1234567890)."),
    ],
    payload: MeetingUpdate,
    db: Annotated[Session, Depends(get_db)],
    x_host_token: Annotated[
        str | None,
        Header(alias="X-Host-Token", description=HOST_TOKEN_HEADER_DESC),
    ] = None,
) -> MeetingPublicResponse:
    meeting = meeting_service.update_meeting(
        db, code, payload, host_token=x_host_token
    )
    return MeetingPublicResponse.model_validate(meeting)
