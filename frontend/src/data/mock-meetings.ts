import type { MeetingSummary } from "@/types/meeting";

export const QUICK_INVITE_CODE = "842-910-3574";

export const MOCK_UPCOMING_MEETINGS: readonly MeetingSummary[] = [
  {
    id: "mtg-up-1",
    meetingCode: "842-910-3574",
    title: "Frontend Architecture & WebRTC Sync",
    description: "Review signaling flow and peer connection lifecycle.",
    scheduledAt: "2026-12-13T04:00:00.000Z",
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
    scheduledAt: "2026-12-13T09:30:00.000Z",
    durationMinutes: 30,
    status: "scheduled",
    hostName: "Guest Host",
  },
  {
    id: "mtg-up-3",
    meetingCode: "603-882-1940",
    title: "Design System Accessibility Audit",
    description: "Keyboard navigation and responsive grid verification.",
    scheduledAt: "2026-12-14T11:00:00.000Z",
    durationMinutes: 60,
    status: "scheduled",
    hostName: "Ananya Verma",
  },
] as const;

export const MOCK_RECENT_MEETINGS: readonly MeetingSummary[] = [
  {
    id: "mtg-rec-1",
    meetingCode: "371-405-9283",
    title: "Sprint Planning & Issue Breakdown",
    scheduledAt: "2026-12-12T10:00:00.000Z",
    durationMinutes: 50,
    status: "ended",
    hostName: "Parv Sood",
    participantCount: 6,
  },
  {
    id: "mtg-rec-2",
    meetingCode: "924-118-6502",
    title: "FastAPI Health & CORS Check-In",
    scheduledAt: "2026-12-11T15:30:00.000Z",
    durationMinutes: 25,
    status: "ended",
    hostName: "Rohan Mehta",
    participantCount: 3,
  },
] as const;

export function buildJoinInviteUrl(meetingCode: string, origin?: string): string {
  const baseUrl =
    origin && origin.length > 0
      ? origin
      : process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  return `${baseUrl.replace(/\/+$/, "")}/join/${meetingCode}`;
}
