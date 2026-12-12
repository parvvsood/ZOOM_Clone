"""Typed Pydantic v2 schemas and close codes for WebSocket room signaling."""

from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, model_validator

WS_CLOSE_NORMAL = 1000
WS_CLOSE_MEETING_ENDED = 4000
WS_CLOSE_INVALID_HANDSHAKE = 4400
WS_CLOSE_UNAUTHORIZED = 4401
WS_CLOSE_FORBIDDEN = 4403
WS_CLOSE_NOT_FOUND = 4404
WS_CLOSE_ALREADY_CONNECTED = 4409


class AuthenticateMessage(BaseModel):
    """Initial WebSocket authentication frame establishing participant and optional host credentials."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["authenticate"]
    participant_id: int = Field(..., gt=0)
    participant_token: str | None = Field(default=None, min_length=1, max_length=512)
    host_token: str | None = Field(default=None, min_length=1, max_length=512)
    audio_enabled: bool = False
    video_enabled: bool = False
    screen_sharing: bool = False


class WebRTCOfferMessage(BaseModel):
    """Inbound WebRTC SDP offer targeted to a specific peer."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["webrtc_offer"]
    target_peer_id: int = Field(..., gt=0)
    sdp: dict[str, Any] | str

    @model_validator(mode="after")
    def validate_non_empty_sdp(self) -> "WebRTCOfferMessage":
        if isinstance(self.sdp, str) and not self.sdp.strip():
            raise ValueError("sdp cannot be empty.")
        if isinstance(self.sdp, dict) and not self.sdp:
            raise ValueError("sdp cannot be empty.")
        return self


class WebRTCAnswerMessage(BaseModel):
    """Inbound WebRTC SDP answer targeted to a specific peer."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["webrtc_answer"]
    target_peer_id: int = Field(..., gt=0)
    sdp: dict[str, Any] | str

    @model_validator(mode="after")
    def validate_non_empty_sdp(self) -> "WebRTCAnswerMessage":
        if isinstance(self.sdp, str) and not self.sdp.strip():
            raise ValueError("sdp cannot be empty.")
        if isinstance(self.sdp, dict) and not self.sdp:
            raise ValueError("sdp cannot be empty.")
        return self


class IceCandidateMessage(BaseModel):
    """Inbound WebRTC ICE candidate targeted to a specific peer."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["ice_candidate"]
    target_peer_id: int = Field(..., gt=0)
    candidate: dict[str, Any] | str

    @model_validator(mode="after")
    def validate_non_empty_candidate(self) -> "IceCandidateMessage":
        if isinstance(self.candidate, str) and not self.candidate.strip():
            raise ValueError("candidate cannot be empty.")
        if isinstance(self.candidate, dict) and not self.candidate:
            raise ValueError("candidate cannot be empty.")
        return self


class MediaStateUpdateMessage(BaseModel):
    """Inbound local media toggle update for the sending peer only."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["media_state_update"]
    audio_enabled: bool | None = None
    video_enabled: bool | None = None
    screen_sharing: bool | None = None

    @model_validator(mode="after")
    def validate_at_least_one_field(self) -> "MediaStateUpdateMessage":
        if (
            self.audio_enabled is None
            and self.video_enabled is None
            and self.screen_sharing is None
        ):
            raise ValueError(
                "At least one of audio_enabled, video_enabled, or screen_sharing must be provided."
            )
        return self


class MutePeerMessage(BaseModel):
    """Inbound host control requesting a specific participant to mute their microphone."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["mute_peer"]
    target_peer_id: int = Field(..., gt=0)
    host_token: str | None = Field(default=None, min_length=1, max_length=512)


class MuteAllMessage(BaseModel):
    """Inbound host control requesting all non-host participants to mute."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["mute_all"]
    host_token: str | None = Field(default=None, min_length=1, max_length=512)


class KickPeerMessage(BaseModel):
    """Inbound host control removing a participant from the active room."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["kick_peer"]
    target_peer_id: int = Field(..., gt=0)
    reason: str | None = Field(default=None, max_length=200)
    host_token: str | None = Field(default=None, min_length=1, max_length=512)


class EndMeetingMessage(BaseModel):
    """Inbound host control ending the meeting for all connected peers."""

    model_config = ConfigDict(extra="forbid")

    type: Literal["end_meeting"]
    host_token: str | None = Field(default=None, min_length=1, max_length=512)


InboundSignalingMessage = Annotated[
    Union[
        WebRTCOfferMessage,
        WebRTCAnswerMessage,
        IceCandidateMessage,
        MediaStateUpdateMessage,
        MutePeerMessage,
        MuteAllMessage,
        KickPeerMessage,
        EndMeetingMessage,
    ],
    Field(discriminator="type"),
]

INBOUND_SIGNALING_ADAPTER: TypeAdapter[InboundSignalingMessage] = TypeAdapter(
    InboundSignalingMessage
)


class PeerInfo(BaseModel):
    """Public peer state shared with other participants in the room."""

    participant_id: int
    display_name: str
    is_host: bool
    audio_enabled: bool
    video_enabled: bool
    screen_sharing: bool


class SignalingErrorResponse(BaseModel):
    """Structured WebSocket error frame."""

    type: Literal["error"] = "error"
    code: str
    message: str
