import type { RoomParticipantTile } from "./room-layout.ts";

export interface ParticipantHostPermissions {
  canMute: boolean;
  canKick: boolean;
}

export function filterAndSortParticipants(
  tiles: readonly RoomParticipantTile[],
  searchQuery: string,
): RoomParticipantTile[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filtered = normalizedQuery
    ? tiles.filter((tile) =>
        tile.displayName.toLowerCase().includes(normalizedQuery),
      )
    : [...tiles];

  return filtered.sort((a, b) => {
    if (a.isHost !== b.isHost) {
      return a.isHost ? -1 : 1;
    }
    if (a.isLocal !== b.isLocal) {
      return a.isLocal ? -1 : 1;
    }
    return a.displayName.localeCompare(b.displayName);
  });
}

export function getParticipantHostPermissions(
  tile: RoomParticipantTile,
  isCurrentUserHost: boolean,
): ParticipantHostPermissions {
  if (!isCurrentUserHost || tile.isLocal || tile.isHost) {
    return { canMute: false, canKick: false };
  }
  return { canMute: true, canKick: true };
}
