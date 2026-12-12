import { ActionCardGrid } from "@/components/dashboard/ActionCardGrid";
import { DashboardMeetings } from "@/components/dashboard/DashboardMeetings";
import { DashboardWelcome } from "@/components/dashboard/DashboardWelcome";
import { LiveClockCard } from "@/components/dashboard/LiveClockCard";

export default function HomePage() {
  return (
    <div className="space-y-6">
      <DashboardWelcome />

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-6 lg:col-span-5">
          <LiveClockCard />
          <ActionCardGrid />
        </div>

        <DashboardMeetings />
      </div>
    </div>
  );
}
