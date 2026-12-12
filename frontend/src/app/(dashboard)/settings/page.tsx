import { Settings } from "lucide-react";

export default function SettingsPage() {
  return (
    <section className="rounded-2xl border border-border-subtle bg-surface p-6 shadow-xs sm:p-8">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-zoom-blue-soft text-zoom-blue">
        <Settings className="h-5 w-5" aria-hidden="true" />
      </div>
      <h2 className="mt-4 text-xl font-semibold tracking-tight text-ink">
        Settings &amp; Profile
      </h2>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-secondary">
        Placeholder route for verifying Settings navigation and profile
        indicator routing.
      </p>
    </section>
  );
}
