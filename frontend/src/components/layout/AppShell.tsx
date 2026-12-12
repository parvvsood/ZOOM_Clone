"use client";

import { useCallback, useRef, useState } from "react";
import { usePathname } from "next/navigation";

import { MobileNav } from "./MobileNav";
import { Sidebar } from "./Sidebar";
import { TopHeader } from "./TopHeader";

interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const pathname = usePathname();
  const [openPathname, setOpenPathname] = useState<string | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  const isMobileNavOpen = openPathname === pathname;

  const handleOpenMobileNav = useCallback(() => {
    setOpenPathname(pathname);
  }, [pathname]);

  const handleCloseMobileNav = useCallback(() => {
    setOpenPathname(null);
  }, []);

  return (
    <div className="flex min-h-screen w-full overflow-x-hidden bg-canvas text-ink">
      <Sidebar />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopHeader
          isMobileNavOpen={isMobileNavOpen}
          onOpenMobileNav={handleOpenMobileNav}
          menuButtonRef={menuButtonRef}
        />

        <main
          id="main-content"
          className="flex-1 min-w-0 px-4 py-6 pb-24 sm:px-6 md:px-8 md:pb-8"
        >
          <div className="mx-auto w-full max-w-6xl">{children}</div>
        </main>
      </div>

      <MobileNav
        isOpen={isMobileNavOpen}
        onClose={handleCloseMobileNav}
        returnFocusTo={menuButtonRef}
      />
    </div>
  );
}
