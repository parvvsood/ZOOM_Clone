import type { MeetingSummary } from "@/types/meeting";

export const QUICK_INVITE_CODE = "842-910-3574";

function createRelativeOffsetIso(anchor: Date, minutesOffset: number): string {
  return new Date(anchor.getTime() + minutesOffset * 60_000).toISOString();
}

function createRelativeDayTimeIso(
  anchor: Date,
  dayOffset: number,
  hour: number,
  minute: number,
): string {
  const target = new Date(anchor);
  target.setDate(target.getDate() + dayOffset);
  target.setHours(hour, minute, 0, 0);
  return target.toISOString();
}

export function createMockUpcomingMeetings(
  anchor: Date,
): readonly MeetingSummary[] {
  return [
    {
      id: "mtg-up-1",
      meetingCode: "842-910-3574",
      title: "Frontend Architecture & WebRTC Sync",
      description: "Review signaling flow and peer connection lifecycle.",
      scheduledAt: createRelativeOffsetIso(anchor, -15),
      durationMinutes: 45,
      status: "active",
      hostName: "Parv Sood",
      participantCount: 4,
    },
    {
      id: "mtg-up-2",
      meetingCode: "519-304-7721",
      title: "Scaler Labs Weekly Standup",
      description: "Milestone progress check-in and demo walkthrough.",
      scheduledAt: createRelativeOffsetIso(anchor, 120),
      durationMinutes: 30,
      status: "scheduled",
      hostName: "Guest Host",
    },
    {
      id: "mtg-up-3",
      meetingCode: "603-882-1940",
      title: "Design System Accessibility Audit",
      description: "Keyboard navigation and responsive grid verification.",
      scheduledAt: createRelativeDayTimeIso(anchor, 1, 11, 0),
      durationMinutes: 60,
      status: "scheduled",
      hostName: "Ananya Verma",
    },
  ];
}

export function createMockRecentMeetings(
  anchor: Date,
): readonly MeetingSummary[] {
  return [
    {
      id: "mtg-rec-1",
      meetingCode: "371-405-9283",
      title: "Sprint Planning & Issue Breakdown",
      scheduledAt: createRelativeDayTimeIso(anchor, -1, 14, 0),
      durationMinutes: 50,
      status: "ended",
      hostName: "Parv Sood",
      participantCount: 6,
    },
    {
      id: "mtg-rec-2",
      meetingCode: "924-118-6502",
      title: "FastAPI Health & CORS Check-In",
      scheduledAt: createRelativeDayTimeIso(anchor, -2, 10, 30),
      durationMinutes: 25,
      status: "ended",
      hostName: "Rohan Mehta",
      participantCount: 3,
    },
  ];
}

export function buildJoinInviteUrl(meetingCode: string, origin?: string): string {
  const baseUrl =
    origin && origin.length > 0
      ? origin
      : process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${baseUrl.replace(/\/+$/, "")}/join/${meetingCode}`;
}
