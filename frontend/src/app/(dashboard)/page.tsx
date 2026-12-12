import { DashboardMeetings } from "@/components/dashboard/DashboardMeetings";
import { DashboardWelcome } from "@/components/dashboard/DashboardWelcome";

export default function HomePage() {
  return (
    <div className="space-y-6">
      <DashboardWelcome />
      <DashboardMeetings />
    </div>
  );
}
