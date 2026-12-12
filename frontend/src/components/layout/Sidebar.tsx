"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Video } from "lucide-react";

import { NAV_ITEMS, isNavItemActive } from "./nav-items";

export function Sidebar() {
  const pathname = usePathname();

  return (
    <aside
      aria-label="Primary navigation"
      className="hidden md:flex md:w-20 lg:w-64 shrink-0 flex-col border-r border-border-subtle bg-surface"
    >
      {/* Brand header */}
      <div className="flex h-16 items-center justify-center border-b border-border-subtle px-3 lg:justify-start lg:px-5">
        <Link
          href="/"
          className="flex items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
          aria-label="Zoom Clone Home"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-zoom-blue text-white shadow-xs">
            <Video className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="hidden lg:flex flex-col">
            <span className="text-base font-semibold tracking-tight text-ink">
              Zoom Clone
            </span>
            <span className="text-[11px] font-medium text-ink-muted">
              Video Workspace
            </span>
          </span>
        </Link>
      </div>

      {/* Navigation links */}
      <nav className="flex-1 space-y-1.5 px-2.5 py-4 lg:px-3" aria-label="Sidebar links">
        {NAV_ITEMS.map((item) => {
          const active = isNavItemActive(pathname, item.href);
          const Icon = item.icon;

          return (
            <Link
              key={item.id}
              href={item.href}
              title={item.label}
              aria-label={item.label}
              aria-current={active ? "page" : undefined}
              className={`group relative flex items-center justify-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue lg:justify-start ${
                active
                  ? "bg-zoom-blue-soft font-semibold text-zoom-blue"
                  : "font-medium text-ink-secondary hover:bg-muted-surface hover:text-ink"
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-zoom-blue"
                />
              )}
              <Icon
                className={`h-5 w-5 shrink-0 ${
                  active
                    ? "text-zoom-blue"
                    : "text-ink-muted group-hover:text-ink"
                }`}
                aria-hidden="true"
              />
              <span className="hidden lg:inline truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Profile / workspace status footer */}
      <div className="border-t border-border-subtle p-3 lg:p-4">
        <Link
          href="/settings"
          title="Profile & Settings"
          className="flex items-center justify-center gap-3 rounded-xl border border-border-subtle bg-canvas p-2 transition-colors hover:border-border-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue lg:justify-start lg:px-3 lg:py-2.5"
        >
          <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zoom-blue text-xs font-semibold text-white">
            GH
            <span
              aria-hidden="true"
              className="absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[var(--status-success)]"
            />
          </span>
          <span className="hidden min-w-0 lg:flex flex-col">
            <span className="truncate text-xs font-semibold text-ink">
              Guest Host
            </span>
            <span className="truncate text-[11px] text-ink-muted">
              Workspace Ready
            </span>
          </span>
        </Link>
      </div>
    </aside>
  );
}
