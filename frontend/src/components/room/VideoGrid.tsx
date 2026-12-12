"use client";

import {
  type RoomParticipantTile,
  getVideoGridConfig,
} from "@/lib/room-layout";
import { VideoTile } from "./VideoTile";

interface VideoGridProps {
  tiles: RoomParticipantTile[];
  screenShareTile: RoomParticipantTile | null;
}

export function VideoGrid({ tiles, screenShareTile }: VideoGridProps) {
  const hasScreenShare = screenShareTile !== null;
  const layout = getVideoGridConfig(tiles.length, hasScreenShare);

  if (hasScreenShare && screenShareTile) {
    return (
      <section
        aria-label="Screen sharing and participant video layout"
        data-layout-mode={layout.mode}
        className="flex min-h-0 flex-1 flex-col gap-3 lg:flex-row lg:gap-4"
      >
        <div className="flex min-h-0 flex-1 items-center justify-center">
          <VideoTile tile={screenShareTile} variant="presentation" />
        </div>

        <aside
          aria-label="Participants strip"
          className="shrink-0 overflow-y-auto lg:w-72 xl:w-80"
        >
          <div className={layout.gridClassName}>
            {tiles.map((tile) => (
              <div key={tile.key} className={layout.tileWrapperClassName}>
                <VideoTile tile={tile} variant="strip" />
              </div>
            ))}
          </div>
        </aside>
      </section>
    );
  }

  return (
    <section
      aria-label="Meeting video grid"
      data-layout-mode={layout.mode}
      className="flex min-h-0 flex-1 items-center overflow-y-auto py-1"
    >
      <div className={layout.gridClassName}>
        {tiles.map((tile) => (
          <div key={tile.key} className={layout.tileWrapperClassName}>
            <VideoTile tile={tile} variant="grid" />
          </div>
        ))}
      </div>
    </section>
  );
}
