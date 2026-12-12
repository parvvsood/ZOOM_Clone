"""Automated WebSocket signaling & room state tests using FastAPI TestClient."""

import asyncio
from collections.abc import Generator
from typing import Any

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import Engine
from sqlalchemy.orm import Session, sessionmaker
from starlette.websockets import WebSocketDisconnect

from app.core.database import get_db
from app.main import create_app
from app.models.meeting import Meeting, MeetingStatus, Participant
from app.schemas.signaling import (
    WS_CLOSE_FORBIDDEN,
    WS_CLOSE_INVALID_HANDSHAKE,
    WS_CLOSE_MEETING_ENDED,
    WS_CLOSE_NOT_FOUND,
)
from app.services.signaling_manager import PeerConnectionState, SignalingManager


@pytest.fixture
def signaling_manager() -> SignalingManager:
    """Provide an isolated SignalingManager per test."""
    return SignalingManager()


@pytest.fixture
def ws_client(
    db_engine: Engine,
    signaling_manager: SignalingManager,
) -> Generator[TestClient, None, None]:
    """Provide a FastAPI TestClient wired to an isolated SQLite engine and manager."""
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

    test_app = create_app(
        db_engine=db_engine,
        signaling_manager=signaling_manager,
    )
    test_app.dependency_overrides[get_db] = _override_get_db

    with TestClient(test_app) as client:
        yield client

    test_app.dependency_overrides.clear()


def _create_meeting_and_participants(
    client: TestClient,
    *,
    guest_count: int = 1,
) -> tuple[str, str, int, list[int]]:
    """Create an instant active meeting via REST and register host + guest participants."""
    create_resp = client.post(
        "/api/meetings",
        json={
            "is_instant": True,
            "title": "Realtime Architecture Sync",
            "duration_minutes": 45,
            "host_name": "Alice Host",
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    code = created["meeting_code"]
    host_token = created["host_token"]

    host_join = client.post(
        f"/api/meetings/{code}/join",
        json={"display_name": "Alice Host"},
        headers={"X-Host-Token": host_token},
    )
    assert host_join.status_code == 200
    host_id = host_join.json()["participant_id"]

    guest_ids: list[int] = []
    for idx in range(1, guest_count + 1):
        guest_join = client.post(
            f"/api/meetings/{code}/join",
            json={"display_name": f"Guest {idx}"},
        )
        assert guest_join.status_code == 200
        guest_ids.append(guest_join.json()["participant_id"])

    return code, host_token, host_id, guest_ids


def _assert_no_secrets(payload: Any, raw_token: str | None = None) -> None:
    serialized = str(payload)
    assert "host_token_hash" not in serialized
    assert "host_token" not in serialized
    if raw_token:
        assert raw_token not in serialized


def test_host_and_guest_auth_presence_and_initial_room_state(
    ws_client: TestClient,
    signaling_manager: SignalingManager,
) -> None:
    code, host_token, host_id, [guest_id] = _create_meeting_and_participants(
        ws_client, guest_count=1
    )
    unformatted_code = code.replace("-", "")

    with ws_client.websocket_connect(f"/ws/rooms/{code}") as host_ws:
        host_ws.send_json(
            {
                "type": "authenticate",
                "participant_id": host_id,
                "host_token": host_token,
                "audio_enabled": True,
                "video_enabled": False,
            }
        )
        host_state = host_ws.receive_json()
        _assert_no_secrets(host_state, host_token)
        assert host_state["type"] == "room_state"
        assert host_state["meeting_code"] == code
        assert host_state["self_peer"] == {
            "participant_id": host_id,
            "display_name": "Alice Host",
            "is_host": True,
            "audio_enabled": True,
            "video_enabled": False,
            "screen_sharing": False,
        }
        assert host_state["peers"] == []

        with ws_client.websocket_connect(f"/ws/rooms/{unformatted_code}") as guest_ws:
            guest_ws.send_json(
                {
                    "type": "authenticate",
                    "participant_id": guest_id,
                    "audio_enabled": False,
                    "video_enabled": True,
                }
            )
            guest_state = guest_ws.receive_json()
            _assert_no_secrets(guest_state, host_token)
            assert guest_state["type"] == "room_state"
            assert guest_state["meeting_code"] == code
            assert guest_state["self_peer"]["is_host"] is False
            assert guest_state["peers"] == [host_state["self_peer"]]

            joined_evt = host_ws.receive_json()
            _assert_no_secrets(joined_evt, host_token)
            assert joined_evt == {
                "type": "peer_joined",
                "meeting_code": code,
                "peer": {
                    "participant_id": guest_id,
                    "display_name": "Guest 1",
                    "is_host": False,
                    "audio_enabled": False,
                    "video_enabled": True,
                    "screen_sharing": False,
                },
            }
            assert signaling_manager.peer_count(code) == 2

        left_evt = host_ws.receive_json()
        assert left_evt == {
            "type": "peer_left",
            "meeting_code": code,
            "participant_id": guest_id,
            "reason": "disconnected",
        }
        assert signaling_manager.peer_count(code) == 1

    assert signaling_manager.peer_count(code) == 0
    assert signaling_manager.has_room(code) is False
    assert signaling_manager.room_count == 0


def test_unknown_and_ended_meeting_rejected_before_accept(
    ws_client: TestClient,
    signaling_manager: SignalingManager,
) -> None:
    with pytest.raises(WebSocketDisconnect) as missing_exc:
        with ws_client.websocket_connect("/ws/rooms/999-999-9999"):
            pass
    assert missing_exc.value.code == WS_CLOSE_NOT_FOUND

    code, host_token, _host_id, _ = _create_meeting_and_participants(
        ws_client, guest_count=0
    )
    end_resp = ws_client.post(
        f"/api/meetings/{code}/end",
        headers={"X-Host-Token": host_token},
    )
    assert end_resp.status_code == 200

    with pytest.raises(WebSocketDisconnect) as ended_exc:
        with ws_client.websocket_connect(f"/ws/rooms/{code}"):
            pass
    assert ended_exc.value.code == WS_CLOSE_MEETING_ENDED
    assert signaling_manager.room_count == 0


def test_invalid_participant_token_and_handshake_rejected(
    ws_client: TestClient,
    signaling_manager: SignalingManager,
) -> None:
    code, host_token, host_id, [guest_id] = _create_meeting_and_participants(
        ws_client, guest_count=1
    )
    other_code, _other_token, _other_host, [other_guest] = (
        _create_meeting_and_participants(ws_client, guest_count=1)
    )

    # Nonexistent participant ID
    with ws_client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json({"type": "authenticate", "participant_id": 999999})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert err["code"] == "invalid_participant"
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_json()
        assert exc_info.value.code == WS_CLOSE_NOT_FOUND

    # Participant registered in a different meeting cannot join this room
    with ws_client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json({"type": "authenticate", "participant_id": other_guest})
        err = ws.receive_json()
        assert err["code"] == "invalid_participant"
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_json()
        assert exc_info.value.code == WS_CLOSE_NOT_FOUND

    # Host participant missing host_token
    with ws_client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json({"type": "authenticate", "participant_id": host_id})
        err = ws.receive_json()
        assert err["code"] == "forbidden"
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_json()
        assert exc_info.value.code == WS_CLOSE_FORBIDDEN

    # Host participant with wrong host_token
    with ws_client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json(
            {
                "type": "authenticate",
                "participant_id": host_id,
                "host_token": "wrong-token-value",
            }
        )
        err = ws.receive_json()
        assert err["code"] == "forbidden"
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_json()
        assert exc_info.value.code == WS_CLOSE_FORBIDDEN

    # Guest attempting invalid host_token or forged is_host field
    with ws_client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json(
            {
                "type": "authenticate",
                "participant_id": guest_id,
                "host_token": "bad-guest-token",
            }
        )
        err = ws.receive_json()
        assert err["code"] == "forbidden"
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_json()
        assert exc_info.value.code == WS_CLOSE_FORBIDDEN

    with ws_client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json(
            {
                "type": "authenticate",
                "participant_id": guest_id,
                "is_host": True,
            }
        )
        err = ws.receive_json()
        assert err["code"] == "invalid_handshake"
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_json()
        assert exc_info.value.code == WS_CLOSE_INVALID_HANDSHAKE

    # Signaling before authentication is rejected
    with ws_client.websocket_connect(f"/ws/rooms/{code}") as ws:
        ws.send_json({"type": "mute_all"})
        err = ws.receive_json()
        assert err["code"] == "invalid_handshake"
        with pytest.raises(WebSocketDisconnect) as exc_info:
            ws.receive_json()
        assert exc_info.value.code == WS_CLOSE_INVALID_HANDSHAKE

    assert signaling_manager.room_count == 0
    assert other_code != code


def test_targeted_webrtc_relay_and_media_state_broadcast_with_three_peers(
    ws_client: TestClient,
) -> None:
    code, host_token, host_id, [guest1_id, guest2_id] = (
        _create_meeting_and_participants(ws_client, guest_count=2)
    )

    with (
        ws_client.websocket_connect(f"/ws/rooms/{code}") as host_ws,
        ws_client.websocket_connect(f"/ws/rooms/{code}") as guest1_ws,
        ws_client.websocket_connect(f"/ws/rooms/{code}") as guest2_ws,
    ):
        host_ws.send_json(
            {
                "type": "authenticate",
                "participant_id": host_id,
                "host_token": host_token,
            }
        )
        assert host_ws.receive_json()["type"] == "room_state"

        guest1_ws.send_json({"type": "authenticate", "participant_id": guest1_id})
        assert guest1_ws.receive_json()["type"] == "room_state"
        assert host_ws.receive_json()["type"] == "peer_joined"

        guest2_ws.send_json({"type": "authenticate", "participant_id": guest2_id})
        g2_state = guest2_ws.receive_json()
        assert g2_state["type"] == "room_state"
        assert {p["participant_id"] for p in g2_state["peers"]} == {host_id, guest1_id}
        assert host_ws.receive_json()["type"] == "peer_joined"
        assert guest1_ws.receive_json()["type"] == "peer_joined"

        # 1) Offer from Host -> Guest 1 only
        host_ws.send_json(
            {
                "type": "webrtc_offer",
                "target_peer_id": guest1_id,
                "sdp": {"type": "offer", "sdp": "v=0\r\no=host..."},
            }
        )
        relayed_offer = guest1_ws.receive_json()
        assert relayed_offer == {
            "type": "webrtc_offer",
            "from_peer_id": host_id,
            "target_peer_id": guest1_id,
            "sdp": {"type": "offer", "sdp": "v=0\r\no=host..."},
        }

        # 2) Answer from Guest 1 -> Host only
        guest1_ws.send_json(
            {
                "type": "webrtc_answer",
                "target_peer_id": host_id,
                "sdp": {"type": "answer", "sdp": "v=0\r\no=guest1..."},
            }
        )
        relayed_answer = host_ws.receive_json()
        assert relayed_answer == {
            "type": "webrtc_answer",
            "from_peer_id": guest1_id,
            "target_peer_id": host_id,
            "sdp": {"type": "answer", "sdp": "v=0\r\no=guest1..."},
        }

        # 3) ICE Candidate from Host -> Guest 1 only
        host_ws.send_json(
            {
                "type": "ice_candidate",
                "target_peer_id": guest1_id,
                "candidate": {"candidate": "candidate:1 1 UDP ...", "sdpMid": "0"},
            }
        )
        relayed_ice = guest1_ws.receive_json()
        assert relayed_ice == {
            "type": "ice_candidate",
            "from_peer_id": host_id,
            "target_peer_id": guest1_id,
            "candidate": {"candidate": "candidate:1 1 UDP ...", "sdpMid": "0"},
        }

        # Confirm Guest 2 did NOT receive private SDP/ICE by verifying its next message is media_state_update!
        guest1_ws.send_json(
            {
                "type": "media_state_update",
                "audio_enabled": True,
                "video_enabled": True,
                "screen_sharing": True,
            }
        )
        expected_media_evt = {
            "type": "peer_media_updated",
            "meeting_code": code,
            "participant_id": guest1_id,
            "audio_enabled": True,
            "video_enabled": True,
            "screen_sharing": True,
        }
        assert host_ws.receive_json() == expected_media_evt
        assert guest2_ws.receive_json() == expected_media_evt


def test_unauthorized_guest_host_controls_rejected_without_side_effects(
    ws_client: TestClient,
    db_session: Session,
) -> None:
    code, host_token, host_id, [guest1_id, guest2_id] = (
        _create_meeting_and_participants(ws_client, guest_count=2)
    )

    with (
        ws_client.websocket_connect(f"/ws/rooms/{code}") as host_ws,
        ws_client.websocket_connect(f"/ws/rooms/{code}") as guest1_ws,
        ws_client.websocket_connect(f"/ws/rooms/{code}") as guest2_ws,
    ):
        host_ws.send_json(
            {
                "type": "authenticate",
                "participant_id": host_id,
                "host_token": host_token,
            }
        )
        host_ws.receive_json()

        guest1_ws.send_json({"type": "authenticate", "participant_id": guest1_id})
        guest1_ws.receive_json()
        host_ws.receive_json()

        guest2_ws.send_json({"type": "authenticate", "participant_id": guest2_id})
        guest2_ws.receive_json()
        host_ws.receive_json()
        guest1_ws.receive_json()

        for payload in (
            {"type": "mute_peer", "target_peer_id": guest2_id},
            {"type": "mute_all"},
            {"type": "kick_peer", "target_peer_id": guest2_id},
            {"type": "end_meeting"},
        ):
            guest1_ws.send_json(payload)
            err = guest1_ws.receive_json()
            assert err["type"] == "error"
            assert err["code"] == "forbidden"

        # Verify meeting stays active and Guest 2 can still broadcast normally
        db_session.expire_all()
        meeting = db_session.query(Meeting).filter_by(meeting_code=code).one()
        assert meeting.status == MeetingStatus.ACTIVE.value

        guest2_ws.send_json({"type": "media_state_update", "audio_enabled": True})
        assert host_ws.receive_json()["type"] == "peer_media_updated"
        assert guest1_ws.receive_json()["type"] == "peer_media_updated"


def test_authorized_host_mute_kick_and_end_meeting_lifecycle(
    ws_client: TestClient,
    db_session: Session,
    signaling_manager: SignalingManager,
) -> None:
    code, host_token, host_id, [guest1_id, guest2_id] = (
        _create_meeting_and_participants(ws_client, guest_count=2)
    )

    with (
        ws_client.websocket_connect(f"/ws/rooms/{code}") as host_ws,
        ws_client.websocket_connect(f"/ws/rooms/{code}") as guest1_ws,
        ws_client.websocket_connect(f"/ws/rooms/{code}") as guest2_ws,
    ):
        host_ws.send_json(
            {
                "type": "authenticate",
                "participant_id": host_id,
                "host_token": host_token,
            }
        )
        host_ws.receive_json()

        guest1_ws.send_json({"type": "authenticate", "participant_id": guest1_id})
        guest1_ws.receive_json()
        host_ws.receive_json()

        guest2_ws.send_json({"type": "authenticate", "participant_id": guest2_id})
        guest2_ws.receive_json()
        host_ws.receive_json()
        guest1_ws.receive_json()

        # 1) Host mute_peer -> Guest 1 only
        host_ws.send_json({"type": "mute_peer", "target_peer_id": guest1_id})
        assert host_ws.receive_json() == {
            "type": "host_action_ack",
            "action": "mute_peer",
            "target_peer_id": guest1_id,
        }
        assert guest1_ws.receive_json() == {
            "type": "force_mute",
            "meeting_code": code,
            "participant_id": guest1_id,
            "by_peer_id": host_id,
        }

        # 2) Host mute_all -> Guests 1 & 2, host excluded
        host_ws.send_json({"type": "mute_all"})
        ack = host_ws.receive_json()
        assert ack["type"] == "host_action_ack"
        assert ack["action"] == "mute_all"
        assert set(ack["affected_peer_ids"]) == {guest1_id, guest2_id}
        assert guest1_ws.receive_json()["type"] == "force_mute"
        assert guest2_ws.receive_json()["type"] == "force_mute"

        # 3) Host cannot kick host
        host_ws.send_json({"type": "kick_peer", "target_peer_id": host_id})
        err = host_ws.receive_json()
        assert err["code"] == "forbidden"

        # 4) Host kicks Guest 1 -> Guest 1 receives kicked + closes; Guest 2 + Host receive peer_left
        host_ws.send_json(
            {
                "type": "kick_peer",
                "target_peer_id": guest1_id,
                "reason": "Disruptive audio",
            }
        )
        kicked_notice = guest1_ws.receive_json()
        assert kicked_notice == {
            "type": "kicked",
            "meeting_code": code,
            "participant_id": guest1_id,
            "by_peer_id": host_id,
            "reason": "Disruptive audio",
        }
        with pytest.raises(WebSocketDisconnect) as kicked_close:
            guest1_ws.receive_json()
        assert kicked_close.value.code == WS_CLOSE_FORBIDDEN

        host_msgs = [host_ws.receive_json(), host_ws.receive_json()]
        assert {"type": "peer_left", "meeting_code": code, "participant_id": guest1_id, "reason": "kicked"} in host_msgs
        assert {"type": "host_action_ack", "action": "kick_peer", "target_peer_id": guest1_id} in host_msgs
        assert guest2_ws.receive_json() == {
            "type": "peer_left",
            "meeting_code": code,
            "participant_id": guest1_id,
            "reason": "kicked",
        }
        assert signaling_manager.peer_count(code) == 2

        # Kicked participant cannot reconnect with same participant_id
        with ws_client.websocket_connect(f"/ws/rooms/{code}") as kicked_reconnect_ws:
            kicked_reconnect_ws.send_json(
                {"type": "authenticate", "participant_id": guest1_id}
            )
            err = kicked_reconnect_ws.receive_json()
            assert err["code"] == "participant_inactive"
            with pytest.raises(WebSocketDisconnect) as exc_info:
                kicked_reconnect_ws.receive_json()
            assert exc_info.value.code == WS_CLOSE_FORBIDDEN

        # 5) Host ends meeting -> all remaining peers notified & disconnected, DB ended, room cleaned
        host_ws.send_json({"type": "end_meeting"})
        host_ended = host_ws.receive_json()
        guest2_ended = guest2_ws.receive_json()
        assert host_ended["type"] == "meeting_ended"
        assert host_ended["meeting_code"] == code
        assert host_ended["ended_by_peer_id"] == host_id
        assert host_ended["ended_at"] is not None
        assert guest2_ended == host_ended

        with pytest.raises(WebSocketDisconnect) as host_close:
            host_ws.receive_json()
        assert host_close.value.code == WS_CLOSE_MEETING_ENDED

        with pytest.raises(WebSocketDisconnect) as guest2_close:
            guest2_ws.receive_json()
        assert guest2_close.value.code == WS_CLOSE_MEETING_ENDED

    assert signaling_manager.room_count == 0
    assert signaling_manager.has_room(code) is False

    db_session.expire_all()
    meeting = db_session.query(Meeting).filter_by(meeting_code=code).one()
    assert meeting.status == MeetingStatus.ENDED.value
    assert meeting.ended_at is not None
    participants = db_session.query(Participant).filter_by(meeting_id=meeting.id).all()
    assert all(p.left_at is not None for p in participants)


def test_malformed_unsupported_and_invalid_target_messages_handled_gracefully(
    ws_client: TestClient,
) -> None:
    code, host_token, host_id, _ = _create_meeting_and_participants(
        ws_client, guest_count=0
    )

    with ws_client.websocket_connect(f"/ws/rooms/{code}") as host_ws:
        host_ws.send_json(
            {
                "type": "authenticate",
                "participant_id": host_id,
                "host_token": host_token,
            }
        )
        assert host_ws.receive_json()["type"] == "room_state"

        # Malformed JSON
        host_ws.send_text("{not-valid-json")
        assert host_ws.receive_json()["code"] == "malformed_json"

        # Non-object JSON
        host_ws.send_text("[1, 2, 3]")
        assert host_ws.receive_json()["code"] == "malformed_json"

        # Unsupported message type
        host_ws.send_json({"type": "unknown_event"})
        assert host_ws.receive_json()["code"] == "unsupported_message_type"

        # Validation error (empty media update / spoofed participant_id)
        host_ws.send_json({"type": "media_state_update"})
        assert host_ws.receive_json()["code"] == "validation_error"

        host_ws.send_json(
            {
                "type": "media_state_update",
                "participant_id": 999,
                "audio_enabled": True,
            }
        )
        assert host_ws.receive_json()["code"] == "validation_error"

        # Invalid self-target & disconnected target
        host_ws.send_json(
            {
                "type": "webrtc_offer",
                "target_peer_id": host_id,
                "sdp": "v=0...",
            }
        )
        assert host_ws.receive_json()["code"] == "invalid_target"

        host_ws.send_json(
            {
                "type": "ice_candidate",
                "target_peer_id": 88888,
                "candidate": "candidate:1 ...",
            }
        )
        assert host_ws.receive_json()["code"] == "invalid_target"


def test_multiple_rooms_isolated_and_duplicate_cleanup_safe(
    ws_client: TestClient,
    signaling_manager: SignalingManager,
) -> None:
    code_a, token_a, host_a, [guest_a] = _create_meeting_and_participants(
        ws_client, guest_count=1
    )
    code_b, token_b, host_b, _ = _create_meeting_and_participants(
        ws_client, guest_count=0
    )

    with (
        ws_client.websocket_connect(f"/ws/rooms/{code_a}") as ws_a_host,
        ws_client.websocket_connect(f"/ws/rooms/{code_b}") as ws_b_host,
    ):
        ws_a_host.send_json(
            {"type": "authenticate", "participant_id": host_a, "host_token": token_a}
        )
        ws_a_host.receive_json()

        ws_b_host.send_json(
            {"type": "authenticate", "participant_id": host_b, "host_token": token_b}
        )
        ws_b_host.receive_json()

        assert signaling_manager.room_count == 2

        with ws_client.websocket_connect(f"/ws/rooms/{code_a}") as ws_a_guest:
            ws_a_guest.send_json({"type": "authenticate", "participant_id": guest_a})
            ws_a_guest.receive_json()
            assert ws_a_host.receive_json()["type"] == "peer_joined"
            assert signaling_manager.peer_count(code_a) == 2
            assert signaling_manager.peer_count(code_b) == 1

        assert ws_a_host.receive_json()["type"] == "peer_left"

        # Room B host still sees zero cross-room events; can cleanly update media
        ws_b_host.send_json({"type": "media_state_update", "video_enabled": True})
        assert signaling_manager.peer_count(code_b) == 1

    assert signaling_manager.room_count == 0


def test_signaling_manager_duplicate_unregister_and_failed_send_cleanup() -> None:
    """Directly verify duplicate disconnect idempotency and broken WebSocket cleanup."""

    class BrokenWebSocket:
        async def send_json(self, _payload: dict[str, Any]) -> None:
            raise RuntimeError("Socket closed unexpectedly")

    async def _scenario() -> None:
        manager = SignalingManager()
        peer1 = PeerConnectionState(
            participant_id=1,
            display_name="Peer One",
            is_host=True,
            websocket=BrokenWebSocket(),  # type: ignore[arg-type]
        )
        await manager.register_peer("111-222-3333", peer1)
        assert manager.peer_count("111-222-3333") == 1

        # Failed send removes stale peer and prunes empty room automatically
        sent = await manager.send_to_peer(
            "111-222-3333",
            1,
            {"type": "force_mute", "participant_id": 1},
        )
        assert sent is False
        assert manager.peer_count("111-222-3333") == 0
        assert manager.room_count == 0

        # Subsequent duplicate unregister calls are strict no-ops
        assert await manager.unregister_peer("111-222-3333", 1, peer1.connection_id) is None
        assert await manager.unregister_peer("111-222-3333", 1) is None

        # Stale connection_id cannot evict a newer connection for the same participant_id
        peer2_old = PeerConnectionState(
            participant_id=2,
            display_name="Peer Two",
            is_host=False,
            websocket=BrokenWebSocket(),  # type: ignore[arg-type]
        )
        peer2_new = PeerConnectionState(
            participant_id=2,
            display_name="Peer Two",
            is_host=False,
            websocket=BrokenWebSocket(),  # type: ignore[arg-type]
        )
        await manager.register_peer("111-222-3333", peer2_old)
        await manager.register_peer("111-222-3333", peer2_new)
        assert await manager.unregister_peer("111-222-3333", 2, peer2_old.connection_id) is None
        assert manager.peer_count("111-222-3333") == 1
        assert (
            await manager.unregister_peer("111-222-3333", 2, peer2_new.connection_id)
            is peer2_new
        )
        assert manager.room_count == 0

    asyncio.run(_scenario())
