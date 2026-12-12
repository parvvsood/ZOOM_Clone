import { ActionCardGrid } from "@/components/dashboard/ActionCardGrid";
import { DashboardWelcome } from "@/components/dashboard/DashboardWelcome";
import { LiveClockCard } from "@/components/dashboard/LiveClockCard";
import { RecentMeetingsPanel } from "@/components/dashboard/RecentMeetingsPanel";
import { UpcomingMeetingsPanel } from "@/components/dashboard/UpcomingMeetingsPanel";
import {
  MOCK_RECENT_MEETINGS,
  MOCK_UPCOMING_MEETINGS,
} from "@/data/mock-meetings";

export default function HomePage() {
  return (
    <div className="space-y-6">
      <DashboardWelcome />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-6 lg:col-span-5">
          <LiveClockCard />
          <ActionCardGrid />
        </div>

        <div className="min-w-0 space-y-6 lg:col-span-7">
          <UpcomingMeetingsPanel meetings={MOCK_UPCOMING_MEETINGS} />
          <RecentMeetingsPanel meetings={MOCK_RECENT_MEETINGS} />
        </div>
      </div>
    </div>
  );
}
