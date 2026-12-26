"use client";

import { useEffect, useState } from "react";
import { SidebarV2 as Sidebar } from "@/components/sidebar-v2";
import { TopAppBar } from "@/components/top-app-bar";
import type { Notification } from "@/lib/data/notifications";

export function OwnerShell({
  userName,
  notifications,
  hasUnreadMessages,
  searchProjects,
  searchCarpenters,
  orgName,
  orgLogoUrl,
  children,
}: {
  userName: string;
  notifications: Notification[];
  hasUnreadMessages: boolean;
  searchProjects: { id: number; name: string; address: string }[];
  searchCarpenters: { id: number; name: string }[];
  orgName: string;
  orgLogoUrl: string | null;
  children: React.ReactNode;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    setCollapsed(localStorage.getItem("nh-sidebar-collapsed") === "true");
  }, []);

  function toggleCollapse() {
    setCollapsed((c) => {
      localStorage.setItem("nh-sidebar-collapsed", String(!c));
      return !c;
    });
  }

  return (
    <div className="min-h-screen bg-background">
      <Sidebar
        hasUnreadMessages={hasUnreadMessages}
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        userName={userName}
        collapsed={collapsed}
        onToggleCollapse={toggleCollapse}
        orgName={orgName}
        orgLogoUrl={orgLogoUrl}
      />
      <TopAppBar
        userName={userName}
        notifications={notifications}
        onMenuClick={() => setMenuOpen(true)}
        searchProjects={searchProjects}
        searchCarpenters={searchCarpenters}
        collapsed={collapsed}
      />
      <main className={`${collapsed ? "lg:ml-20" : "lg:ml-64"} pt-24 px-container-padding pb-section-gap max-w-[1440px]`}>
        {children}
      </main>
    </div>
  );
}
