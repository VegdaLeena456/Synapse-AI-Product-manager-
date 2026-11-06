"use client";

import { useState } from "react";
import { usePathname } from "next/navigation";
import { Sidebar } from "@/components/layout/Sidebar";
import { Header } from "@/components/layout/Header";
import { ModeSelector } from "@/components/layout/mode-selector";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const pathname = usePathname();

  // Hide sidebar (<aside>) on the project list page (/projects).
  // Show sidebar in project view page (Research Hub /projects/[id]) and Knowledge Base (/knowledge).
  const isProjectListPage = pathname === "/projects";
  

  return (
    <div style={{
      display: "flex",
      flexDirection: "column",
      height: "100vh",
      overflow: "hidden",
      backgroundColor: "var(--bg)"
    }}>
      {/* ── Full Width Header (same on every dashboard page + modes dropdown) ── */}
     <Header onSearchClick={() => {}} />

      {/* ── Body: Sidebar + Content ───────────────────────────────────── */}
      <div style={{ display: "flex", flex: 1, overflow: "hidden" }}>

        {/* Sidebar (only rendered when NOT on the project list page) */}
        {!isProjectListPage && (
          <Sidebar isExpanded={sidebarExpanded} onToggle={() => setSidebarExpanded((prev) => !prev)} />
        )}

        {/* Main Content */}
        <div style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          minWidth: 0,
          overflow: "auto"
        }}>
          {children}
        </div>
      </div>
    </div>
  );
}