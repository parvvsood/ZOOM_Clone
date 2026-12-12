import type { LucideIcon } from "lucide-react";
import { Calendar, Home, Settings, Video } from "lucide-react";

export interface NavItem {
  id: "home" | "meetings" | "schedule" | "settings";
  label: string;
  href: string;
  icon: LucideIcon;
  description: string;
}

export interface PageMeta {
  title: string;
  subtitle: string;
}

export const NAV_ITEMS: readonly NavItem[] = [
  {
    id: "home",
    label: "Home",
    href: "/",
    icon: Home,
    description: "Workspace overview and quick meeting actions",
  },
  {
    id: "meetings",
    label: "Meetings",
    href: "/meetings",
    icon: Video,
    description: "Upcoming and recent meetings directory",
  },
  {
    id: "schedule",
    label: "Schedule",
    href: "/schedule",
    icon: Calendar,
    description: "Plan meetings and manage calendar invites",
  },
  {
    id: "settings",
    label: "Settings",
    href: "/settings",
    icon: Settings,
    description: "Profile, audio/video preferences, and workspace info",
  },
] as const;

export function isNavItemActive(pathname: string, href: string): boolean {
  if (href === "/") {
    return pathname === "/";
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function getPageMeta(pathname: string): PageMeta {
  const matched = NAV_ITEMS.find((item) => isNavItemActive(pathname, item.href));
  if (matched) {
    return {
      title: matched.label,
      subtitle: matched.description,
    };
  }
  return {
    title: "Workspace",
    subtitle: "Zoom Clone video conferencing",
  };
}
