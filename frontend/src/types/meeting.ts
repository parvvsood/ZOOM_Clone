export type MeetingStatus = "scheduled" | "active" | "ended";
export type ParticipantRole = "host" | "participant";
export type MeetingCategory = "upcoming" | "recent";

export interface MeetingRecord {
  id: number;
  meeting_code: string;
  title: string;
  description: string | null;
  scheduled_at: string;
  duration_minutes: number;
  status: MeetingStatus;
  host_name: string;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
}

export interface ParticipantRecord {
  id: number;
  meeting_id: number;
  display_name: string;
  role: ParticipantRole;
  joined_at: string;
  left_at: string | null;
}

export interface MeetingDetailResult extends MeetingRecord {
  participants: ParticipantRecord[];
}

export interface MeetingCreatePayload {
  is_instant?: boolean;
  title: string;
  description?: string | null;
  scheduled_at?: string | null;
  duration_minutes?: number;
  host_name: string;
}

export interface MeetingCreateResult extends MeetingRecord {
  host_token: string;
}

export interface MeetingUpdatePayload {
  title?: string;
  description?: string | null;
  scheduled_at?: string;
  duration_minutes?: number;
}

export interface MeetingJoinPayload {
  display_name: string;
}

export interface MeetingJoinResult {
  participant_id: number;
  meeting_code: string;
  display_name: string;
  role: ParticipantRole;
  joined_at: string;
  participant_token?: string;
}

export interface MeetingListResult {
  upcoming: MeetingRecord[];
  recent: MeetingRecord[];
}

export interface MeetingSummary {
  id: string;
  meetingCode: string;
  title: string;
  description?: string;
  scheduledAt: string;
  durationMinutes: number;
  status: MeetingStatus;
  hostName: string;
  startedAt?: string;
  endedAt?: string;
}

export function mapMeetingRecordToSummary(record: MeetingRecord): MeetingSummary {
  return {
    id: String(record.id),
    meetingCode: record.meeting_code,
    title: record.title,
    description: record.description ?? undefined,
    scheduledAt: record.scheduled_at,
    durationMinutes: record.duration_minutes,
    status: record.status,
    hostName: record.host_name,
    startedAt: record.started_at ?? undefined,
    endedAt: record.ended_at ?? undefined,
  };
}
