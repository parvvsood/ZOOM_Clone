export type MeetingStatus = "scheduled" | "active" | "ended";

export interface MeetingSummary {
  id: string;
  meetingCode: string;
  title: string;
  description?: string;
  scheduledAt: string;
  durationMinutes: number;
  status: MeetingStatus;
  hostName: string;
  participantCount?: number;
}
