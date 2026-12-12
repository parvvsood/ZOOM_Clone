import { LayoutGrid, ShieldCheck, Smartphone } from "lucide-react";

export default function HomePage() {
  return (
    <section className="space-y-6">
      <div className="rounded-2xl border border-border-subtle bg-surface p-6 shadow-xs sm:p-8">
        <span className="inline-flex items-center rounded-full bg-zoom-blue-soft px-3 py-1 text-xs font-semibold text-zoom-blue">
          Design System &amp; Layout Shell
        </span>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight text-ink">
          Welcome to Zoom Clone
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-secondary">
          The Zoom-inspired design system, desktop sidebar, tablet rail, top
          header, and accessible mobile navigation shell are active. Dashboard
          action cards and meeting panels will be added in Issue #4.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zoom-blue-soft text-zoom-blue">
            <LayoutGrid className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-sm font-semibold text-ink">
            Modular Shell
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Dashboard routes share AppShell while upcoming /join and /room
            routes remain cleanly isolated.
          </p>
        </div>

        <div className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zoom-blue-soft text-zoom-blue">
            <Smartphone className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-sm font-semibold text-ink">
            Responsive Breakpoints
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Adapts cleanly across 375px mobile, 768px tablet, and 1280px desktop
            viewports without horizontal overflow.
          </p>
        </div>

        <div className="rounded-2xl border border-border-subtle bg-surface p-5 shadow-xs md:col-span-2 lg:col-span-1">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-zoom-blue-soft text-zoom-blue">
            <ShieldCheck className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-sm font-semibold text-ink">
            Keyboard Accessible
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-ink-muted">
            Mobile drawer supports backdrop dismissal, Escape-key closing, and
            focus restoration.
          </p>
        </div>
      </div>
    </section>
  );
}
