import type { LucideIcon } from "lucide-react";

interface MeetingListSkeletonProps {
  count?: number;
  label?: string;
}

export function MeetingListSkeleton({
  count = 2,
  label = "Loading meetings",
}: MeetingListSkeletonProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="space-y-3"
    >
      {Array.from({ length: count }).map((_, index) => (
        <div
          key={index}
          className="animate-pulse rounded-xl border border-border-subtle bg-canvas p-4"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="h-5 w-16 rounded-full bg-slate-200" />
                <div className="h-4 w-24 rounded bg-slate-200" />
              </div>
              <div className="h-4 w-48 rounded bg-slate-200 sm:w-64" />
              <div className="h-3.5 w-36 rounded bg-slate-200" />
            </div>

            <div className="flex items-center gap-2">
              <div className="h-8 w-20 rounded-lg bg-slate-200" />
              <div className="h-8 w-16 rounded-lg bg-slate-200" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

interface EmptyMeetingsStateProps {
  icon: LucideIcon;
  title: string;
  description: string;
}

export function EmptyMeetingsState({
  icon: Icon,
  title,
  description,
}: EmptyMeetingsStateProps) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border-strong bg-canvas px-6 py-10 text-center">
      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-zoom-blue-soft text-zoom-blue">
        <Icon className="h-5 w-5" aria-hidden="true" />
      </span>
      <h4 className="mt-3 text-sm font-semibold text-ink">{title}</h4>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-ink-muted">
        {description}
      </p>
    </div>
  );
}
