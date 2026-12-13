export interface PeerPublicInfo {
  participant_id: number;
  display_name: string;
  is_host: boolean;
  audio_enabled: boolean;
  video_enabled: boolean;
  screen_sharing: boolean;
}

export interface AuthenticateOutboundMessage {
  type: "authenticate";
  participant_id: number;
  participant_token?: string;
  host_token?: string;
  audio_enabled: boolean;
  video_enabled: boolean;
  screen_sharing: boolean;
}

export interface WebRTCOfferOutboundMessage {
  type: "webrtc_offer";
  target_peer_id: number;
  sdp: RTCSessionDescriptionInit;
}

export interface WebRTCAnswerOutboundMessage {
  type: "webrtc_answer";
  target_peer_id: number;
  sdp: RTCSessionDescriptionInit;
}

export interface IceCandidateOutboundMessage {
  type: "ice_candidate";
  target_peer_id: number;
  candidate: RTCIceCandidateInit;
}

export interface MediaStateUpdateOutboundMessage {
  type: "media_state_update";
  audio_enabled?: boolean;
  video_enabled?: boolean;
  screen_sharing?: boolean;
}

export interface EndMeetingOutboundMessage {
  type: "end_meeting";
  host_token?: string;
}

export interface MutePeerOutboundMessage {
  type: "mute_peer";
  target_peer_id: number;
  host_token?: string;
}

export interface MuteAllOutboundMessage {
  type: "mute_all";
  host_token?: string;
}

export interface KickPeerOutboundMessage {
  type: "kick_peer";
  target_peer_id: number;
  reason?: string;
  host_token?: string;
}

export type OutboundClientMessage =
  | AuthenticateOutboundMessage
  | WebRTCOfferOutboundMessage
  | WebRTCAnswerOutboundMessage
  | IceCandidateOutboundMessage
  | MediaStateUpdateOutboundMessage
  | MutePeerOutboundMessage
  | MuteAllOutboundMessage
  | KickPeerOutboundMessage
  | EndMeetingOutboundMessage;

export interface RoomStateInboundMessage {
  type: "room_state";
  meeting_code: string;
  self_peer: PeerPublicInfo;
  peers: PeerPublicInfo[];
}

export interface PeerJoinedInboundMessage {
  type: "peer_joined";
  meeting_code: string;
  peer: PeerPublicInfo;
}

export interface PeerLeftInboundMessage {
  type: "peer_left";
  meeting_code: string;
  participant_id: number;
  reason: string;
}

export interface PeerMediaUpdatedInboundMessage {
  type: "peer_media_updated";
  meeting_code: string;
  participant_id: number;
  audio_enabled: boolean;
  video_enabled: boolean;
  screen_sharing: boolean;
}

export interface WebRTCOfferInboundMessage {
  type: "webrtc_offer";
  from_peer_id: number;
  target_peer_id: number;
  sdp: RTCSessionDescriptionInit | string;
}

export interface WebRTCAnswerInboundMessage {
  type: "webrtc_answer";
  from_peer_id: number;
  target_peer_id: number;
  sdp: RTCSessionDescriptionInit | string;
}

export interface IceCandidateInboundMessage {
  type: "ice_candidate";
  from_peer_id: number;
  target_peer_id: number;
  candidate: RTCIceCandidateInit | string;
}

export interface ForceMuteInboundMessage {
  type: "force_mute";
  meeting_code: string;
  participant_id: number;
  by_peer_id: number;
}

export interface KickedInboundMessage {
  type: "kicked";
  meeting_code: string;
  participant_id: number;
  by_peer_id: number;
  reason: string;
}

export interface MeetingEndedInboundMessage {
  type: "meeting_ended";
  meeting_code: string;
  ended_by_peer_id: number;
  ended_at: string | null;
}

export interface SignalingErrorInboundMessage {
  type: "error";
  code: string;
  message: string;
}

export interface HostActionAckInboundMessage {
  type: "host_action_ack";
  action: string;
  target_peer_id?: number;
  affected_peer_ids?: number[];
}

export type InboundServerMessage =
  | RoomStateInboundMessage
  | PeerJoinedInboundMessage
  | PeerLeftInboundMessage
  | PeerMediaUpdatedInboundMessage
  | WebRTCOfferInboundMessage
  | WebRTCAnswerInboundMessage
  | IceCandidateInboundMessage
  | ForceMuteInboundMessage
  | KickedInboundMessage
  | MeetingEndedInboundMessage
  | SignalingErrorInboundMessage
  | HostActionAckInboundMessage;

function isPeerPublicInfo(value: unknown): value is PeerPublicInfo {
  if (!value || typeof value !== "object") {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.participant_id === "number" &&
    typeof obj.display_name === "string" &&
    typeof obj.is_host === "boolean" &&
    typeof obj.audio_enabled === "boolean" &&
    typeof obj.video_enabled === "boolean" &&
    typeof obj.screen_sharing === "boolean"
  );
}

export function parseInboundServerMessage(
  rawData: string,
): InboundServerMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawData);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object") {
    return null;
  }
  const msg = parsed as Record<string, unknown>;
  if (typeof msg.type !== "string") {
    return null;
  }

  switch (msg.type) {
    case "room_state":
      if (
        typeof msg.meeting_code === "string" &&
        isPeerPublicInfo(msg.self_peer) &&
        Array.isArray(msg.peers) &&
        msg.peers.every(isPeerPublicInfo)
      ) {
        return msg as unknown as RoomStateInboundMessage;
      }
      return null;

    case "peer_joined":
      if (typeof msg.meeting_code === "string" && isPeerPublicInfo(msg.peer)) {
        return msg as unknown as PeerJoinedInboundMessage;
      }
      return null;

    case "peer_left":
      if (
        typeof msg.meeting_code === "string" &&
        typeof msg.participant_id === "number" &&
        typeof msg.reason === "string"
      ) {
        return msg as unknown as PeerLeftInboundMessage;
      }
      return null;

    case "peer_media_updated":
      if (
        typeof msg.meeting_code === "string" &&
        typeof msg.participant_id === "number" &&
        typeof msg.audio_enabled === "boolean" &&
        typeof msg.video_enabled === "boolean" &&
        typeof msg.screen_sharing === "boolean"
      ) {
        return msg as unknown as PeerMediaUpdatedInboundMessage;
      }
      return null;

    case "webrtc_offer":
    case "webrtc_answer":
      if (
        typeof msg.from_peer_id === "number" &&
        typeof msg.target_peer_id === "number" &&
        msg.sdp !== undefined
      ) {
        return msg as unknown as WebRTCOfferInboundMessage | WebRTCAnswerInboundMessage;
      }
      return null;

    case "ice_candidate":
      if (
        typeof msg.from_peer_id === "number" &&
        typeof msg.target_peer_id === "number" &&
        msg.candidate !== undefined
      ) {
        return msg as unknown as IceCandidateInboundMessage;
      }
      return null;

    case "force_mute":
      if (
        typeof msg.meeting_code === "string" &&
        typeof msg.participant_id === "number" &&
        typeof msg.by_peer_id === "number"
      ) {
        return msg as unknown as ForceMuteInboundMessage;
      }
      return null;

    case "kicked":
      if (
        typeof msg.meeting_code === "string" &&
        typeof msg.participant_id === "number" &&
        typeof msg.by_peer_id === "number" &&
        typeof msg.reason === "string"
      ) {
        return msg as unknown as KickedInboundMessage;
      }
      return null;

    case "meeting_ended":
      if (
        typeof msg.meeting_code === "string" &&
        typeof msg.ended_by_peer_id === "number"
      ) {
        return msg as unknown as MeetingEndedInboundMessage;
      }
      return null;

    case "error":
      if (typeof msg.code === "string" && typeof msg.message === "string") {
        return msg as unknown as SignalingErrorInboundMessage;
      }
      return null;

    case "host_action_ack":
      if (typeof msg.action === "string") {
        return msg as unknown as HostActionAckInboundMessage;
      }
      return null;

    default:
      return null;
  }
}

export function shouldInitiateOffer(
  localPeerId: number,
  remotePeerId: number,
): boolean {
  return localPeerId > remotePeerId;
}
