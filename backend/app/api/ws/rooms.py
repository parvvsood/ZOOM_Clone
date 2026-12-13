"""FastAPI WebSocket endpoint for real-time meeting room signaling."""

import asyncio
import json
from collections.abc import Callable
from contextlib import contextmanager
from typing import Any, TypeVar

from fastapi import APIRouter, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.core.database import get_db
from app.core.security import verify_host_token
from app.models.meeting import (
    Meeting,
    MeetingStatus,
    Participant,
    ParticipantRole,
    utc_now,
)
from app.schemas.signaling import (
    INBOUND_SIGNALING_ADAPTER,
    WS_CLOSE_ALREADY_CONNECTED,
    WS_CLOSE_FORBIDDEN,
    WS_CLOSE_INVALID_HANDSHAKE,
    WS_CLOSE_MEETING_ENDED,
    WS_CLOSE_NOT_FOUND,
    WS_CLOSE_UNAUTHORIZED,
    AuthenticateMessage,
    EndMeetingMessage,
    IceCandidateMessage,
    KickPeerMessage,
    MediaStateUpdateMessage,
    MuteAllMessage,
    MutePeerMessage,
    SignalingErrorResponse,
    WebRTCAnswerMessage,
    WebRTCOfferMessage,
)
from app.services import meeting_service
from app.services.signaling_manager import (
    ParticipantAlreadyConnectedError,
    PeerConnectionState,
    SignalingManager,
)

router = APIRouter(tags=["signaling"])

AUTH_HANDSHAKE_TIMEOUT_SECONDS = 10.0

T = TypeVar("T")


@contextmanager
def _scoped_db_session(websocket: WebSocket):
    """Open a short-lived SQLAlchemy Session respecting FastAPI dependency overrides."""
    provider = websocket.app.dependency_overrides.get(get_db, get_db)
    gen = provider()
    db = next(gen)
    try:
        yield db
    except BaseException as exc:
        try:
            gen.throw(exc)
        except StopIteration:
            pass
        raise
    else:
        try:
            next(gen)
        except StopIteration:
            pass
    finally:
        gen.close()


async def _run_db(websocket: WebSocket, fn: Callable[[Session], T]) -> T:
    """Execute a short-lived synchronous DB unit of work off the event loop."""

    def _runner() -> T:
        with _scoped_db_session(websocket) as db:
            return fn(db)

    return await run_in_threadpool(_runner)


def _get_manager(websocket: WebSocket) -> SignalingManager:
    """Return the SignalingManager bound to the active FastAPI application."""
    manager: SignalingManager | None = getattr(
        websocket.app.state, "signaling_manager", None
    )
    if manager is None:
        manager = SignalingManager()
        websocket.app.state.signaling_manager = manager
    return manager


async def _send_error(websocket: WebSocket, code: str, message: str) -> None:
    """Send a structured signaling error frame to a client WebSocket."""
    payload = SignalingErrorResponse(code=code, message=message).model_dump()
    try:
        await websocket.send_json(payload)
    except Exception:
        pass


def _check_meeting_joinable(db: Session, normalized_code: str) -> tuple[bool, int | None, str | None]:
    """Validate that a meeting exists and has not ended prior to WS accept."""
    meeting = db.scalar(
        select(Meeting).where(Meeting.meeting_code == normalized_code)
    )
    if meeting is None:
        return (False, WS_CLOSE_NOT_FOUND, f"Meeting '{normalized_code}' not found.")
    if meeting.status == MeetingStatus.ENDED.value:
        return (False, WS_CLOSE_MEETING_ENDED, "Meeting has already ended.")
    return (True, None, None)


def _verify_ws_participant(
    db: Session,
    normalized_code: str,
    auth: AuthenticateMessage,
) -> tuple[bool, int | None, str | None, str | None, str | None, bool, str | None]:
    """Verify participant existence, meeting state, and server-side host authorization."""
    meeting = db.scalar(
        select(Meeting).where(Meeting.meeting_code == normalized_code)
    )
    if meeting is None:
        return (
            False,
            WS_CLOSE_NOT_FOUND,
            "not_found",
            f"Meeting '{normalized_code}' not found.",
            None,
            False,
            None,
        )
    if meeting.status == MeetingStatus.ENDED.value:
        return (
            False,
            WS_CLOSE_MEETING_ENDED,
            "meeting_ended",
            "Meeting has already ended.",
            None,
            False,
            None,
        )

    participant = db.scalar(
        select(Participant).where(
            Participant.id == auth.participant_id,
            Participant.meeting_id == meeting.id,
        )
    )
    if participant is None:
        return (
            False,
            WS_CLOSE_NOT_FOUND,
            "invalid_participant",
            "Participant record was not found for this meeting.",
            None,
            False,
            None,
        )
    if participant.left_at is not None:
        return (
            False,
            WS_CLOSE_FORBIDDEN,
            "participant_inactive",
            "Participant is no longer active in this meeting.",
            None,
            False,
            None,
        )

    if (
        participant.participant_token_expires_at is not None
        and participant.participant_token_expires_at <= utc_now()
    ):
        return (
            False,
            WS_CLOSE_UNAUTHORIZED,
            "token_expired",
            "Participant connection token has expired.",
            None,
            False,
            None,
        )

    cleaned_host_token = (
        auth.host_token.strip() if auth.host_token is not None else None
    )
    cleaned_participant_token = (
        auth.participant_token.strip() if auth.participant_token is not None else None
    )
    is_host = False

    if participant.role == ParticipantRole.HOST.value:
        if not cleaned_host_token or not verify_host_token(
            cleaned_host_token, meeting.host_token_hash
        ):
            return (
                False,
                WS_CLOSE_FORBIDDEN,
                "forbidden",
                "Valid host credentials are required for host connection.",
                None,
                False,
                None,
            )
        if auth.participant_token is not None:
            if (
                not participant.participant_token_hash
                or not cleaned_participant_token
                or not verify_host_token(
                    cleaned_participant_token, participant.participant_token_hash
                )
            ):
                return (
                    False,
                    WS_CLOSE_FORBIDDEN,
                    "forbidden",
                    "Invalid participant connection token.",
                    None,
                    False,
                    None,
                )
        is_host = True
    else:
        if auth.host_token is not None:
            return (
                False,
                WS_CLOSE_FORBIDDEN,
                "forbidden",
                "Participants cannot authenticate with host credentials.",
                None,
                False,
                None,
            )
        if not participant.participant_token_hash:
            return (
                False,
                WS_CLOSE_FORBIDDEN,
                "token_revoked",
                "Participant connection token is no longer valid.",
                None,
                False,
                None,
            )
        if not cleaned_participant_token:
            return (
                False,
                WS_CLOSE_UNAUTHORIZED,
                "missing_token",
                "A valid participant connection token is required.",
                None,
                False,
                None,
            )
        if not verify_host_token(
            cleaned_participant_token, participant.participant_token_hash
        ):
            return (
                False,
                WS_CLOSE_FORBIDDEN,
                "forbidden",
                "Invalid participant connection token.",
                None,
                False,
                None,
            )

    return (
        True,
        None,
        None,
        None,
        participant.display_name,
        is_host,
        meeting.host_token_hash,
    )


async def _authenticate_connection(
    websocket: WebSocket,
    normalized_code: str,
) -> tuple[PeerConnectionState, str] | None:
    """Require and validate an initial `authenticate` message over the WebSocket."""
    try:
        raw_text = await asyncio.wait_for(
            websocket.receive_text(),
            timeout=AUTH_HANDSHAKE_TIMEOUT_SECONDS,
        )
    except asyncio.TimeoutError:
        await _send_error(
            websocket,
            "auth_timeout",
            "Authentication handshake timed out.",
        )
        await websocket.close(
            code=WS_CLOSE_INVALID_HANDSHAKE,
            reason="Authentication handshake timed out.",
        )
        return None
    except WebSocketDisconnect:
        return None

    try:
        raw_payload = json.loads(raw_text)
    except json.JSONDecodeError:
        await _send_error(
            websocket,
            "invalid_handshake",
            "Initial authentication message must be valid JSON.",
        )
        await websocket.close(
            code=WS_CLOSE_INVALID_HANDSHAKE,
            reason="Invalid JSON in authentication handshake.",
        )
        return None

    if not isinstance(raw_payload, dict):
        await _send_error(
            websocket,
            "invalid_handshake",
            "Initial authentication message must be a JSON object.",
        )
        await websocket.close(
            code=WS_CLOSE_INVALID_HANDSHAKE,
            reason="Invalid authentication handshake payload.",
        )
        return None

    try:
        auth_msg = AuthenticateMessage.model_validate(raw_payload)
    except ValidationError:
        await _send_error(
            websocket,
            "invalid_handshake",
            "Connection must begin with a valid authenticate payload before signaling.",
        )
        await websocket.close(
            code=WS_CLOSE_INVALID_HANDSHAKE,
            reason="Authentication required before signaling.",
        )
        return None

    (
        allowed,
        close_code,
        err_code,
        err_msg,
        display_name,
        is_host,
        host_token_hash,
    ) = await _run_db(
        websocket,
        lambda db: _verify_ws_participant(db, normalized_code, auth_msg),
    )

    if not allowed or display_name is None or host_token_hash is None:
        await _send_error(
            websocket,
            err_code or "unauthorized",
            err_msg or "WebSocket authentication failed.",
        )
        await websocket.close(
            code=close_code or WS_CLOSE_FORBIDDEN,
            reason=err_msg or "Authentication failed.",
        )
        return None

    peer = PeerConnectionState(
        participant_id=auth_msg.participant_id,
        display_name=display_name,
        is_host=is_host,
        websocket=websocket,
        audio_enabled=auth_msg.audio_enabled,
        video_enabled=auth_msg.video_enabled,
        screen_sharing=auth_msg.screen_sharing,
    )
    return peer, host_token_hash


async def _handle_webrtc_relay(
    websocket: WebSocket,
    manager: SignalingManager,
    meeting_code: str,
    sender: PeerConnectionState,
    msg: WebRTCOfferMessage | WebRTCAnswerMessage | IceCandidateMessage,
) -> None:
    """Forward SDP offers/answers or ICE candidates strictly to target_peer_id."""
    if msg.target_peer_id == sender.participant_id:
        await _send_error(
            websocket,
            "invalid_target",
            "Cannot send WebRTC signaling message to yourself.",
        )
        return

    if isinstance(msg, (WebRTCOfferMessage, WebRTCAnswerMessage)):
        relay_payload: dict[str, Any] = {
            "type": msg.type,
            "from_peer_id": sender.participant_id,
            "target_peer_id": msg.target_peer_id,
            "sdp": msg.sdp,
        }
    else:
        relay_payload = {
            "type": msg.type,
            "from_peer_id": sender.participant_id,
            "target_peer_id": msg.target_peer_id,
            "candidate": msg.candidate,
        }

    delivered = await manager.send_to_peer(
        meeting_code,
        msg.target_peer_id,
        relay_payload,
    )
    if not delivered:
        await _send_error(
            websocket,
            "invalid_target",
            f"Target participant {msg.target_peer_id} is not connected in this room.",
        )


async def _handle_host_action(
    websocket: WebSocket,
    manager: SignalingManager,
    meeting_code: str,
    sender: PeerConnectionState,
    host_token_hash: str,
    msg: MutePeerMessage | MuteAllMessage | KickPeerMessage | EndMeetingMessage,
) -> bool:
    """Execute server-verified host controls. Returns True if caller loop should exit."""
    if not sender.is_host:
        await _send_error(
            websocket,
            "forbidden",
            "Only the authenticated meeting host can perform this action.",
        )
        return False

    if msg.host_token is not None and (
        not msg.host_token.strip()
        or not verify_host_token(msg.host_token.strip(), host_token_hash)
    ):
        await _send_error(
            websocket,
            "forbidden",
            "Invalid host authorization token.",
        )
        return False

    if isinstance(msg, MutePeerMessage):
        target = await manager.get_peer(meeting_code, msg.target_peer_id)
        if target is None:
            await _send_error(
                websocket,
                "invalid_target",
                f"Target participant {msg.target_peer_id} is not connected in this room.",
            )
            return False

        if target.is_host or target.participant_id == sender.participant_id:
            await _send_error(
                websocket,
                "invalid_target",
                "Host cannot target themselves with mute_peer.",
            )
            return False

        sent = await manager.send_to_peer(
            meeting_code,
            target.participant_id,
            {
                "type": "force_mute",
                "meeting_code": meeting_code,
                "participant_id": target.participant_id,
                "by_peer_id": sender.participant_id,
            },
        )
        if not sent:
            await _send_error(
                websocket,
                "invalid_target",
                f"Target participant {msg.target_peer_id} disconnected before mute delivery.",
            )
            return False

        updated = await manager.update_media_state(
            meeting_code,
            target.participant_id,
            target.connection_id,
            audio_enabled=False,
        )

        await manager.send_direct(
            websocket,
            {
                "type": "host_action_ack",
                "action": "mute_peer",
                "target_peer_id": target.participant_id,
            },
        )
        if updated is not None:
            await manager.broadcast_to_room(
                meeting_code,
                {
                    "type": "peer_media_updated",
                    "meeting_code": meeting_code,
                    "participant_id": updated.participant_id,
                    "audio_enabled": updated.audio_enabled,
                    "video_enabled": updated.video_enabled,
                    "screen_sharing": updated.screen_sharing,
                },
                exclude_peer_id=updated.participant_id,
            )
        return False

    if isinstance(msg, MuteAllMessage):
        peers = await manager.list_peers(meeting_code)
        non_host_targets = [p for p in peers if not p.is_host]
        results = await asyncio.gather(
            *(
                manager.send_to_peer(
                    meeting_code,
                    target.participant_id,
                    {
                        "type": "force_mute",
                        "meeting_code": meeting_code,
                        "participant_id": target.participant_id,
                        "by_peer_id": sender.participant_id,
                    },
                )
                for target in non_host_targets
            ),
            return_exceptions=True,
        )
        delivered_targets = [
            target
            for target, ok in zip(non_host_targets, results, strict=True)
            if ok is True
        ]
        updated_peers = []
        for target in delivered_targets:
            updated = await manager.update_media_state(
                meeting_code,
                target.participant_id,
                target.connection_id,
                audio_enabled=False,
            )
            if updated is not None:
                updated_peers.append(updated)

        affected_ids = [t.participant_id for t in delivered_targets]
        await manager.send_direct(
            websocket,
            {
                "type": "host_action_ack",
                "action": "mute_all",
                "affected_peer_ids": affected_ids,
            },
        )
        for updated in updated_peers:
            await manager.broadcast_to_room(
                meeting_code,
                {
                    "type": "peer_media_updated",
                    "meeting_code": meeting_code,
                    "participant_id": updated.participant_id,
                    "audio_enabled": updated.audio_enabled,
                    "video_enabled": updated.video_enabled,
                    "screen_sharing": updated.screen_sharing,
                },
                exclude_peer_id=updated.participant_id,
            )
        return False

    if isinstance(msg, KickPeerMessage):
        target = await manager.get_peer(meeting_code, msg.target_peer_id)
        if target is None:
            await _send_error(
                websocket,
                "invalid_target",
                f"Target participant {msg.target_peer_id} is not connected in this room.",
            )
            return False

        if target.is_host or target.participant_id == sender.participant_id:
            await _send_error(
                websocket,
                "forbidden",
                "Cannot remove the meeting host.",
            )
            return False

        removed = await manager.unregister_peer(
            meeting_code,
            target.participant_id,
            target.connection_id,
        )
        if removed is None:
            await _send_error(
                websocket,
                "invalid_target",
                f"Target participant {msg.target_peer_id} has already left.",
            )
            return False

        def _mark_kicked(db: Session) -> None:
            meeting = meeting_service.get_meeting_by_code(db, meeting_code)
            meeting_service.mark_participant_left(
                db, meeting.id, target.participant_id
            )

        await _run_db(websocket, _mark_kicked)

        kick_reason = msg.reason.strip() if msg.reason else "Removed by meeting host."
        await manager.send_direct(
            removed.websocket,
            {
                "type": "kicked",
                "meeting_code": meeting_code,
                "participant_id": removed.participant_id,
                "by_peer_id": sender.participant_id,
                "reason": kick_reason,
            },
        )
        try:
            await removed.websocket.close(
                code=WS_CLOSE_FORBIDDEN,
                reason=kick_reason,
            )
        except Exception:
            pass

        await manager.broadcast_to_room(
            meeting_code,
            {
                "type": "peer_left",
                "meeting_code": meeting_code,
                "participant_id": removed.participant_id,
                "reason": "kicked",
            },
        )
        await manager.send_direct(
            websocket,
            {
                "type": "host_action_ack",
                "action": "kick_peer",
                "target_peer_id": removed.participant_id,
            },
        )
        return False

    # EndMeetingMessage
    acquired = await manager.try_mark_ending(meeting_code)
    if not acquired:
        await _send_error(
            websocket,
            "meeting_ending",
            "Meeting termination is already in progress.",
        )
        return False

    def _persist_end(db: Session) -> Meeting:
        meeting = meeting_service.get_meeting_by_code(db, meeting_code)
        return meeting_service.finalize_ended_meeting(db, meeting)

    try:
        ended_meeting = await _run_db(websocket, _persist_end)
    except HTTPException as exc:
        await manager.clear_ending(meeting_code)
        await _send_error(
            websocket,
            "meeting_already_ended" if exc.status_code == 400 else "end_meeting_failed",
            str(exc.detail),
        )
        return False
    except Exception:
        await manager.clear_ending(meeting_code)
        await _send_error(
            websocket,
            "end_meeting_failed",
            "Unable to end meeting due to a server error.",
        )
        return False

    peers_to_close = await manager.pop_room_peers(meeting_code)
    ended_payload = {
        "type": "meeting_ended",
        "meeting_code": meeting_code,
        "ended_by_peer_id": sender.participant_id,
        "ended_at": ended_meeting.ended_at.isoformat()
        if ended_meeting.ended_at
        else None,
    }

    async def _notify_and_close(target_peer: PeerConnectionState) -> None:
        await manager.send_direct(target_peer.websocket, ended_payload)
        try:
            await target_peer.websocket.close(
                code=WS_CLOSE_MEETING_ENDED,
                reason="Meeting ended by host.",
            )
        except Exception:
            pass

    if peers_to_close:
        await asyncio.gather(
            *(_notify_and_close(p) for p in peers_to_close),
            return_exceptions=True,
        )
    return True


@router.websocket("/ws/rooms/{code}")
async def room_signaling_websocket(websocket: WebSocket, code: str) -> None:
    """Authenticate and coordinate WebRTC signaling and host controls for a meeting room."""
    normalized_code = meeting_service.normalize_meeting_code(code)

    joinable, pre_close_code, pre_close_reason = await _run_db(
        websocket,
        lambda db: _check_meeting_joinable(db, normalized_code),
    )
    if not joinable:
        await websocket.close(
            code=pre_close_code or WS_CLOSE_NOT_FOUND,
            reason=pre_close_reason or "Meeting unavailable.",
        )
        return

    await websocket.accept()

    auth_result = await _authenticate_connection(websocket, normalized_code)
    if auth_result is None:
        return

    peer, host_token_hash = auth_result
    manager = _get_manager(websocket)

    try:
        existing_peers = await manager.register_peer(normalized_code, peer)
    except ParticipantAlreadyConnectedError:
        await _send_error(
            websocket,
            "already_connected",
            "This participant already has an active WebSocket connection.",
        )
        await websocket.close(
            code=WS_CLOSE_ALREADY_CONNECTED,
            reason="Participant already connected.",
        )
        return
    except RuntimeError:
        await _send_error(
            websocket,
            "meeting_ended",
            "Meeting is ending and no longer accepting connections.",
        )
        await websocket.close(
            code=WS_CLOSE_MEETING_ENDED,
            reason="Meeting is ending.",
        )
        return

    try:
        await websocket.send_json(
            {
                "type": "room_state",
                "meeting_code": normalized_code,
                "self_peer": peer.to_public_dict(),
                "peers": existing_peers,
            }
        )

        await manager.broadcast_to_room(
            normalized_code,
            {
                "type": "peer_joined",
                "meeting_code": normalized_code,
                "peer": peer.to_public_dict(),
            },
            exclude_connection_id=peer.connection_id,
        )

        while True:
            raw_text = await websocket.receive_text()

            try:
                raw_obj = json.loads(raw_text)
            except json.JSONDecodeError:
                await _send_error(
                    websocket,
                    "malformed_json",
                    "Signaling message must be valid JSON.",
                )
                continue

            if not isinstance(raw_obj, dict):
                await _send_error(
                    websocket,
                    "malformed_json",
                    "Signaling message must be a JSON object.",
                )
                continue

            try:
                msg = INBOUND_SIGNALING_ADAPTER.validate_python(raw_obj)
            except ValidationError:
                msg_type = raw_obj.get("type")
                known_types = {
                    "webrtc_offer",
                    "webrtc_answer",
                    "ice_candidate",
                    "media_state_update",
                    "mute_peer",
                    "mute_all",
                    "kick_peer",
                    "end_meeting",
                }
                if not isinstance(msg_type, str) or msg_type not in known_types:
                    await _send_error(
                        websocket,
                        "unsupported_message_type",
                        "Unsupported or invalid signaling message type.",
                    )
                else:
                    await _send_error(
                        websocket,
                        "validation_error",
                        f"Invalid payload for message type '{msg_type}'.",
                    )
                continue

            if isinstance(
                msg,
                (WebRTCOfferMessage, WebRTCAnswerMessage, IceCandidateMessage),
            ):
                await _handle_webrtc_relay(
                    websocket, manager, normalized_code, peer, msg
                )
            elif isinstance(msg, MediaStateUpdateMessage):
                updated = await manager.update_media_state(
                    normalized_code,
                    peer.participant_id,
                    peer.connection_id,
                    audio_enabled=msg.audio_enabled,
                    video_enabled=msg.video_enabled,
                    screen_sharing=msg.screen_sharing,
                )
                if updated is not None:
                    await manager.broadcast_to_room(
                        normalized_code,
                        {
                            "type": "peer_media_updated",
                            "meeting_code": normalized_code,
                            "participant_id": peer.participant_id,
                            "audio_enabled": updated.audio_enabled,
                            "video_enabled": updated.video_enabled,
                            "screen_sharing": updated.screen_sharing,
                        },
                        exclude_peer_id=peer.participant_id,
                    )
            else:
                should_exit = await _handle_host_action(
                    websocket,
                    manager,
                    normalized_code,
                    peer,
                    host_token_hash,
                    msg,
                )
                if should_exit:
                    break
    except (WebSocketDisconnect, RuntimeError):
        pass
    finally:
        removed = await manager.unregister_peer(
            normalized_code,
            peer.participant_id,
            peer.connection_id,
        )
        if removed is not None:
            await manager.broadcast_to_room(
                normalized_code,
                {
                    "type": "peer_left",
                    "meeting_code": normalized_code,
                    "participant_id": removed.participant_id,
                    "reason": "disconnected",
                },
                notify_on_failure=False,
            )
