"use client";

import type { RefObject } from "react";
import { usePathname } from "next/navigation";
import { Menu, Video } from "lucide-react";

import { getPageMeta } from "./nav-items";

interface TopHeaderProps {
  isMobileNavOpen: boolean;
  onOpenMobileNav: () => void;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
}

export function TopHeader({
  isMobileNavOpen,
  onOpenMobileNav,
  menuButtonRef,
}: TopHeaderProps) {
  const pathname = usePathname();
  const { title, subtitle } = getPageMeta(pathname);

  return (
    <header className="sticky top-0 z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-border-subtle bg-surface/95 px-4 backdrop-blur sm:px-6 md:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <button
          ref={menuButtonRef}
          type="button"
          onClick={onOpenMobileNav}
          aria-label="Open navigation menu"
          aria-expanded={isMobileNavOpen}
          aria-controls="mobile-nav-drawer"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-surface text-ink-secondary transition-colors hover:bg-muted-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue md:hidden"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-zoom-blue text-white md:hidden">
          <Video className="h-4 w-4" aria-hidden="true" />
        </div>

        <div className="min-w-0">
          <h1 className="truncate text-base font-semibold tracking-tight text-ink sm:text-lg">
            {title}
          </h1>
          <p className="hidden truncate text-xs text-ink-muted sm:block">
            {subtitle}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <div className="hidden sm:flex items-center gap-2 rounded-full border border-border-subtle bg-canvas px-3 py-1.5 text-xs font-medium text-ink-secondary">
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full bg-[var(--status-success)]"
          />
          <span>Ready</span>
        </div>

        <div
          aria-label="Current profile: Guest Host"
          className="flex h-9 w-9 items-center justify-center rounded-full bg-zoom-blue-soft text-xs font-semibold text-zoom-blue ring-1 ring-zoom-blue/20"
        >
          GH
        </div>
      </div>
    </header>
  );
}
