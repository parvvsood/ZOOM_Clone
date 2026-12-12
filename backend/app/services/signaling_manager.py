"""In-memory WebSocket signaling and room state management.

Note on deployment topology:
    SignalingManager holds active room and peer state in process memory. This is
    designed for a single FastAPI/Uvicorn worker process; horizontal scaling across
    multiple workers or instances requires shared pub/sub coordination (such as Redis).
"""

import asyncio
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

from fastapi import WebSocket


class ParticipantAlreadyConnectedError(Exception):
    """Raised when an active participant already holds a room WebSocket."""


@dataclass(slots=True)
class PeerConnectionState:
    """In-memory representation of a single authenticated WebSocket peer."""

    participant_id: int
    display_name: str
    is_host: bool
    websocket: WebSocket
    audio_enabled: bool = False
    video_enabled: bool = False
    screen_sharing: bool = False
    connection_id: str = field(default_factory=lambda: uuid4().hex)

    def to_public_dict(self) -> dict[str, Any]:
        """Serialize public peer metadata without WebSocket internals or credentials."""
        return {
            "participant_id": self.participant_id,
            "display_name": self.display_name,
            "is_host": self.is_host,
            "audio_enabled": self.audio_enabled,
            "video_enabled": self.video_enabled,
            "screen_sharing": self.screen_sharing,
        }


@dataclass(slots=True)
class RoomState:
    """Active participants and lifecycle guard for a single meeting room."""

    meeting_code: str
    peers: dict[int, PeerConnectionState] = field(default_factory=dict)
    ending: bool = False


class SignalingManager:
    """Thread/async-safe in-memory coordinator for active meeting signaling rooms."""

    def __init__(self) -> None:
        self._rooms: dict[str, RoomState] = {}
        self._lock = asyncio.Lock()

    @property
    def room_count(self) -> int:
        """Return the number of active rooms currently tracked in memory."""
        return len(self._rooms)

    def peer_count(self, meeting_code: str) -> int:
        """Return the number of active peers currently registered in a room."""
        room = self._rooms.get(meeting_code)
        return len(room.peers) if room is not None else 0

    def has_room(self, meeting_code: str) -> bool:
        """Return whether a room entry currently exists in memory."""
        return meeting_code in self._rooms

    async def register_peer(
        self,
        meeting_code: str,
        peer: PeerConnectionState,
    ) -> list[dict[str, Any]]:
        """Register an authenticated peer in a room, rejecting duplicate active sessions."""
        async with self._lock:
            room = self._rooms.get(meeting_code)
            if room is None:
                room = RoomState(meeting_code=meeting_code)
                self._rooms[meeting_code] = room
            elif room.ending:
                raise RuntimeError("Meeting is currently ending.")

            if peer.participant_id in room.peers:
                raise ParticipantAlreadyConnectedError(
                    f"Participant {peer.participant_id} is already connected."
                )

            existing_peers = [
                existing.to_public_dict()
                for existing in room.peers.values()
            ]
            room.peers[peer.participant_id] = peer
            return existing_peers

    async def unregister_peer(
        self,
        meeting_code: str,
        participant_id: int,
        connection_id: str | None = None,
    ) -> PeerConnectionState | None:
        """Remove a peer by ID (and optional connection_id) and prune empty rooms."""
        async with self._lock:
            room = self._rooms.get(meeting_code)
            if room is None:
                return None

            current = room.peers.get(participant_id)
            if current is None:
                return None

            if connection_id is not None and current.connection_id != connection_id:
                return None

            removed = room.peers.pop(participant_id)
            if not room.peers:
                self._rooms.pop(meeting_code, None)
            return removed

    async def get_peer(
        self,
        meeting_code: str,
        participant_id: int,
    ) -> PeerConnectionState | None:
        """Lookup a connected peer in a room."""
        async with self._lock:
            room = self._rooms.get(meeting_code)
            if room is None:
                return None
            return room.peers.get(participant_id)

    async def list_peers(self, meeting_code: str) -> list[PeerConnectionState]:
        """Return a snapshot list of connected peers in a room."""
        async with self._lock:
            room = self._rooms.get(meeting_code)
            if room is None:
                return []
            return list(room.peers.values())

    async def update_media_state(
        self,
        meeting_code: str,
        participant_id: int,
        connection_id: str,
        *,
        audio_enabled: bool | None = None,
        video_enabled: bool | None = None,
        screen_sharing: bool | None = None,
    ) -> PeerConnectionState | None:
        """Update only the sender's own media state flags under lock."""
        async with self._lock:
            room = self._rooms.get(meeting_code)
            if room is None:
                return None

            peer = room.peers.get(participant_id)
            if peer is None or peer.connection_id != connection_id:
                return None

            if audio_enabled is not None:
                peer.audio_enabled = audio_enabled
            if video_enabled is not None:
                peer.video_enabled = video_enabled
            if screen_sharing is not None:
                peer.screen_sharing = screen_sharing
            return peer

    async def try_mark_ending(self, meeting_code: str) -> bool:
        """Atomically mark a room as ending; returns False if already ending."""
        async with self._lock:
            room = self._rooms.get(meeting_code)
            if room is None:
                return True
            if room.ending:
                return False
            room.ending = True
            return True

    async def clear_ending(self, meeting_code: str) -> None:
        """Reset the ending guard if persistence fails before teardown."""
        async with self._lock:
            room = self._rooms.get(meeting_code)
            if room is not None:
                room.ending = False

    async def pop_room_peers(self, meeting_code: str) -> list[PeerConnectionState]:
        """Atomically remove and return all peers in a room during meeting termination."""
        async with self._lock:
            room = self._rooms.pop(meeting_code, None)
            if room is None:
                return []
            return list(room.peers.values())

    async def send_direct(
        self,
        websocket: WebSocket,
        payload: dict[str, Any],
    ) -> bool:
        """Send JSON directly to a WebSocket, returning False if delivery fails."""
        try:
            await websocket.send_json(payload)
            return True
        except Exception:
            return False

    async def send_to_peer(
        self,
        meeting_code: str,
        target_peer_id: int,
        payload: dict[str, Any],
    ) -> bool:
        """Deliver a targeted JSON payload to a connected peer and prune if broken."""
        target = await self.get_peer(meeting_code, target_peer_id)
        if target is None:
            return False

        sent = await self.send_direct(target.websocket, payload)
        if not sent:
            removed = await self.unregister_peer(
                meeting_code,
                target.participant_id,
                target.connection_id,
            )
            if removed is not None:
                await self.broadcast_to_room(
                    meeting_code,
                    {
                        "type": "peer_left",
                        "meeting_code": meeting_code,
                        "participant_id": removed.participant_id,
                        "reason": "disconnected",
                    },
                    notify_on_failure=False,
                )
        return sent

    async def broadcast_to_room(
        self,
        meeting_code: str,
        payload: dict[str, Any],
        *,
        exclude_peer_id: int | None = None,
        exclude_connection_id: str | None = None,
        notify_on_failure: bool = True,
    ) -> list[int]:
        """Broadcast JSON to all peers in a room (except optional exclusions) safely."""
        peers = await self.list_peers(meeting_code)
        targets = [
            peer
            for peer in peers
            if (exclude_peer_id is None or peer.participant_id != exclude_peer_id)
            and (
                exclude_connection_id is None
                or peer.connection_id != exclude_connection_id
            )
        ]
        if not targets:
            return []

        results = await asyncio.gather(
            *(self.send_direct(peer.websocket, payload) for peer in targets),
            return_exceptions=True,
        )

        delivered_ids: list[int] = []
        failed_peers: list[PeerConnectionState] = []
        for peer, ok in zip(targets, results, strict=True):
            if ok is True:
                delivered_ids.append(peer.participant_id)
            else:
                failed_peers.append(peer)

        for failed in failed_peers:
            removed = await self.unregister_peer(
                meeting_code,
                failed.participant_id,
                failed.connection_id,
            )
            if removed is not None and notify_on_failure:
                await self.broadcast_to_room(
                    meeting_code,
                    {
                        "type": "peer_left",
                        "meeting_code": meeting_code,
                        "participant_id": removed.participant_id,
                        "reason": "disconnected",
                    },
                    notify_on_failure=False,
                )

        return delivered_ids
