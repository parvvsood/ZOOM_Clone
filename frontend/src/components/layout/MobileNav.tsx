"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Video, X } from "lucide-react";

import { NAV_ITEMS, isNavItemActive } from "./nav-items";

interface MobileNavProps {
  isOpen: boolean;
  onClose: () => void;
  returnFocusTo: React.RefObject<HTMLButtonElement | null>;
}

export function MobileNav({
  isOpen,
  onClose,
  returnFocusTo,
}: MobileNavProps) {
  const pathname = usePathname();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      wasOpenRef.current = true;
      closeButtonRef.current?.focus();

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          onClose();
        }
      };

      document.addEventListener("keydown", handleKeyDown);
      return () => {
        document.removeEventListener("keydown", handleKeyDown);
      };
    } else if (wasOpenRef.current) {
      wasOpenRef.current = false;
      returnFocusTo.current?.focus();
    }
  }, [isOpen, onClose, returnFocusTo]);

  return (
    <>
      {/* Accessible slide-over drawer for mobile (<md) */}
      {isOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            onClick={onClose}
            aria-hidden="true"
            className="fixed inset-0 bg-slate-900/40 backdrop-blur-[1px]"
          />

          <div
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="relative z-10 flex h-full w-72 max-w-[85vw] flex-col border-r border-border-subtle bg-surface shadow-xl"
          >
            <div className="flex h-16 items-center justify-between border-b border-border-subtle px-4">
              <Link
                href="/"
                onClick={onClose}
                className="flex items-center gap-2.5 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-zoom-blue text-white">
                  <Video className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="flex flex-col">
                  <span className="text-base font-semibold text-ink">
                    Zoom Clone
                  </span>
                  <span className="text-[11px] text-ink-muted">
                    Video Workspace
                  </span>
                </span>
              </Link>

              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                aria-label="Close navigation menu"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-muted-surface hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue"
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <nav className="flex-1 space-y-1.5 px-3 py-4" aria-label="Mobile drawer links">
              {NAV_ITEMS.map((item) => {
                const active = isNavItemActive(pathname, item.href);
                const Icon = item.icon;

                return (
                  <Link
                    key={item.id}
                    href={item.href}
                    onClick={onClose}
                    aria-current={active ? "page" : undefined}
                    className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zoom-blue ${
                      active
                        ? "bg-zoom-blue-soft font-semibold text-zoom-blue"
                        : "font-medium text-ink-secondary hover:bg-muted-surface hover:text-ink"
                    }`}
                  >
                    <Icon
                      className={`h-5 w-5 shrink-0 ${
                        active ? "text-zoom-blue" : "text-ink-muted"
                      }`}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>

            <div className="border-t border-border-subtle p-4">
              <div className="flex items-center gap-3 rounded-xl border border-border-subtle bg-canvas px-3 py-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-zoom-blue text-xs font-semibold text-white">
                  GH
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-ink">
                    Guest Host
                  </p>
                  <p className="truncate text-[11px] text-ink-muted">
                    Workspace Ready
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fixed compact bottom navigation bar on mobile (<md) */}
      <nav
        aria-label="Mobile bottom navigation"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-border-subtle bg-surface/95 backdrop-blur md:hidden"
      >
        {NAV_ITEMS.map((item) => {
          const active = isNavItemActive(pathname, item.href);
          const Icon = item.icon;

          return (
            <Link
              key={item.id}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={`flex flex-col items-center justify-center gap-1 py-2 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-zoom-blue ${
                active
                  ? "font-semibold text-zoom-blue"
                  : "font-medium text-ink-muted hover:text-ink"
              }`}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}
