"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutGrid, FlaskConical, BookOpen, Settings, PanelLeft, PanelRight, MessageSquare, Plus, Trash2, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { projectsAPI } from "@/lib/api";
import {
  useSessionHistory,
  selectSession,
  startNewChat,
  deleteSessionById,
  formatRelativeTime,
} from "@/lib/session-history-store";

const BOTTOM_ITEMS = [
  { href: "/settings", icon: Settings, label: "Settings" },
];

interface SidebarProps {
  isExpanded?: boolean;
  onToggle?: () => void;
}

export function Sidebar({ isExpanded = false, onToggle }: SidebarProps) {
  const pathname = usePathname();

  // Check if current route is within a specific project (/projects/[id] or /projects/[id]/knowledge)
  const projectMatch = pathname.match(/^\/projects\/([^/]+)/);
  const currentProjectId = projectMatch ? projectMatch[1] : null;
  const isProjectKnowledge = Boolean(currentProjectId && pathname.includes("/knowledge"));
  const isResearchHub = Boolean(currentProjectId && !isProjectKnowledge);
  const [projectName, setProjectName] = useState<string | null>(null);
  const [hoveredSessionId, setHoveredSessionId] = useState<string | null>(null);

  // Live chat-session state published by the Research Hub page
  const history = useSessionHistory();

  useEffect(() => {
    if (!currentProjectId) {
      setProjectName(null);
      return;
    }
    let cancelled = false;
    projectsAPI
      .get(currentProjectId)
      .then((project) => {
        if (!cancelled) setProjectName(project?.name ?? "Project");
      })
      .catch(() => {
        if (!cancelled) setProjectName("Project");
      });
    return () => {
      cancelled = true;
    };
  }, [currentProjectId]);

  const displayName = currentProjectId ? (projectName ?? "Loading…") : "Synapse AI";


  // Route-based active state. When inside a project, Knowledge Base navigates to the project-specific knowledge base.
  const items = [
    {
      href: "/projects",
      icon: LayoutGrid,
      label: "Projects",
      active: pathname === "/projects",
    },
    {
      href: currentProjectId ? `/projects/${currentProjectId}` : "/projects",
      icon: FlaskConical,
      label: "Research Hub",
      active: isResearchHub,
    },
    {
      href: currentProjectId ? `/projects/${currentProjectId}/knowledge` : "/knowledge",
      icon: BookOpen,
      label: "Knowledge Base",
      active: currentProjectId ? isProjectKnowledge : pathname.startsWith("/knowledge"),
    },
  ];

  // Chat history section is shown only while the user is in this project's
  // Research Hub (the page publishes its sessions to the store).
  const showChatHistory = Boolean(
    isExpanded && isResearchHub && history.projectId === currentProjectId
  );

  return (
    <aside
      style={{
        width: isExpanded ? "240px" : "60px",
        minWidth: isExpanded ? "240px" : "60px",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        borderRight: "1px solid var(--border)",
        backgroundColor: "var(--surface)",
        overflow: "hidden",
        transition: "width 0.25s ease, min-width 0.25s ease",
        flexShrink: 0,
      }}
    >


      {/* Top Section - Logo / Title + Toggle */}
      <div
        style={{
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: isExpanded ? "space-between" : "center",
          padding: isExpanded ? "12px 12px 8px 16px" : "12px 0 8px 0",
          gap: "8px",
        }}
      >
        {/* Text only visible when expanded */}
        {isExpanded && (
          <span
            style={{
              fontSize: "15px",
              fontWeight: 600,
              color: "var(--text)",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
           {displayName}
          </span>
        )}

        {/* Toggle Button */}
        <button
          onClick={onToggle}
          title={isExpanded ? "Collapse sidebar" : "Expand sidebar"}
          style={{
            width: "36px",
            height: "36px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "transparent",
            border: "none",
            borderRadius: "8px",
            color: "var(--text-muted)",
            cursor: "pointer",
            transition: "all 0.15s ease",
            flexShrink: 0,
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.color = "var(--text)";
            (e.currentTarget as HTMLElement).style.backgroundColor = "var(--surface-container-low)";
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.color = "var(--text-muted)";
            (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
          }}
        >
          {isExpanded ? <PanelLeft size={18} /> : <PanelRight size={18} />}
        </button>
      </div>

      {/* Main Nav */}
      <nav
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "4px",
          padding: "12px 0",
          width: "100%",
          overflow: "hidden",
        }}
      >
        {items.map(({ href, icon: Icon, label, active }) => {
          const isActive = active;

          return (
            <Link
              key={label}
              href={href}
              style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: isExpanded ? "flex-start" : "center",
                gap: "12px",
                width: isExpanded ? "calc(100% - 24px)" : "40px",
                height: "40px",
                borderRadius: "10px",
                color: isActive ? "#fff" : "var(--text-muted)",
                backgroundColor: isActive ? "rgb(116 36 255)" : "transparent",
                textDecoration: "none",
                transition: "all 0.2s ease",
                padding: isExpanded ? "0 12px" : 0,
                overflow: "hidden",
                whiteSpace: "nowrap",
              }}
            >
              <Icon size={20} style={{ flexShrink: 0 }} />
              {isExpanded && (
                <span
                  style={{
                    fontSize: "14px",
                    fontWeight: 500,
                    opacity: isExpanded ? 1 : 0,
                    transition: "opacity 0.15s ease",
                  }}
                >
                  {label}
                </span>
              )}
              {isActive && (
                <span
                  style={{
                    position: "absolute",
                    right: "-1px",
                    top: "50%",
                    transform: "translateY(-50%)",
                    width: "3px",
                    height: "18px",
                    borderRadius: "3px 0 0 3px",
                    background: "#7C3AED",
                  }}
                />
              )}
            </Link>
          );
        })}

        {/* ── Chat History section (below Knowledge Base, only on Research Hub) ── */}
        {showChatHistory && (
          <div
            style={{
              width: "calc(100% - 24px)",
              marginTop: "8px",
              padding: "10px 4px 0",
              borderTop: "1px solid var(--border)",
              display: "flex",
              flexDirection: "column",
              flex: 1,
              minHeight: 0,
            }}
          >
            {/* Section header + New Chat button */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                padding: "0 4px 6px",
                flexShrink: 0,
              }}
            >
              <span
                style={{
                  fontSize: "10px",
                  fontWeight: 700,
                  letterSpacing: "0.8px",
                  textTransform: "uppercase",
                  color: "var(--text-muted)",
                  whiteSpace: "nowrap",
                }}
              >
                Chat History
              </span>
              <button
                onClick={startNewChat}
                disabled={history.isStreaming}
                title="New Chat"
                aria-label="New Chat"
                style={{
                  width: "22px",
                  height: "22px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  borderRadius: "6px",
                  border: "1px solid rgba(124, 92, 252, 0.35)",
                  background: "linear-gradient(135deg, #7C5CFC, #947dff)",
                  color: "white",
                  cursor: history.isStreaming ? "not-allowed" : "pointer",
                  opacity: history.isStreaming ? 0.6 : 1,
                  padding: 0,
                  flexShrink: 0,
                  transition: "filter 0.15s ease",
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.filter = "brightness(1.15)";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.filter = "none";
                }}
              >
                <Plus size={13} strokeWidth={2.5} />
              </button>
            </div>

            {/* Sessions list (scrollable) */}
            <div
              style={{
                flex: 1,
                minHeight: 0,
                overflowY: "auto",
                display: "flex",
                flexDirection: "column",
                gap: "2px",
                padding: "2px 0 8px",
              }}
            >
              {history.loading && history.sessions.length === 0 && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "center",
                    padding: "14px 0",
                    color: "var(--text-muted)",
                  }}
                >
                  <Loader2 size={14} style={{ animation: "spin 1s linear infinite" }} />
                </div>
              )}

              {!history.loading && history.sessions.length === 0 && (
                <p
                  style={{
                    fontSize: "11px",
                    color: "var(--text-muted)",
                    textAlign: "center",
                    lineHeight: 1.6,
                    margin: "8px 0",
                    padding: "0 4px",
                  }}
                >
                  No previous chats yet.<br />Start a conversation — it will appear here.
                </p>
              )}

              {history.sessions.map((s) => {
                const isActive = s.id === history.activeSessionId;
                const isHovered = hoveredSessionId === s.id;
                const when = formatRelativeTime(s.updated_at || s.created_at);

                return (
                  <a
                    key={s.id}
                    title={s.title}
                    role="button"
                    tabIndex={0}
                    onClick={() => !history.isStreaming && selectSession(s.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !history.isStreaming) selectSession(s.id);
                    }}
                    onMouseEnter={() => setHoveredSessionId(s.id)}
                    onMouseLeave={() => setHoveredSessionId(null)}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "8px",
                      width: "100%",
                      padding: "10px",
                      borderRadius: "8px",
                      cursor: history.isStreaming ? "not-allowed" : "pointer",
                      color: isActive ? "#fff" : "var(--text-muted)",
                      backgroundColor: isActive
                        ? "#2c2c2c"
                        : isHovered
                          ? "var(--surface-container-low)"
                          : "transparent",
                      border: "none",
                      transition: "all 0.15s ease",
                      opacity: history.isStreaming && !isActive ? 0.5 : 1,
                    }}
                  >
                   
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: "12px",
                          fontWeight: isActive ? 600 : 500,
                          color: isActive ? "#fff" : "var(--text)",
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          lineHeight: 1.3,
                        }}
                      >
                        {s.title || "New Chat"}
                      </div>
                      <div
                        style={{
                          fontSize: "9.5px",
                          fontFamily: "'JetBrains Mono', monospace",
                          color: isActive ? "rgba(255,255,255,0.7)" : "var(--text-muted)",
                          marginTop: "1px",
                        }}
                      >
                        {/* {when && `${when} · `} */}
                        {/* {s.message_count} msg{s.message_count === 1 ? "" : "s"} */}
                      </div>
                    </div>
                    {isHovered && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          deleteSessionById(s.id);
                        }}
                        title="Delete session"
                        aria-label="Delete session"
                        style={{
                          width: "20px",
                          height: "20px",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          borderRadius: "5px",
                          border: "none",
                          backgroundColor: "transparent",
                          color: isActive ? "#fff" : "var(--text-muted)",
                          cursor: "pointer",
                          padding: 0,
                          flexShrink: 0,
                          transition: "color 0.15s ease",
                        }}
                        onMouseEnter={(e) => {
                          (e.currentTarget as HTMLElement).style.color = "#F87171";
                        }}
                        onMouseLeave={(e) => {
                          (e.currentTarget as HTMLElement).style.color = isActive
                            ? "#fff"
                            : "var(--text-muted)";
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </a>
                );
              })}
            </div>
          </div>
        )}
      </nav>

      {/* Bottom */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "4px",
          paddingBottom: "16px",
          width: "100%",
          overflow: "hidden",
        }}
      >
        {BOTTOM_ITEMS.map(({ href, icon: Icon, label }) => {
          const isActive = pathname === href || pathname.startsWith(href + "/");

          return (
            <Link
              key={href}
              href={href}
              style={{
                position: "relative",
                display: "flex",
                alignItems: "center",
                justifyContent: isExpanded ? "flex-start" : "center",
                gap: "12px",
                width: isExpanded ? "calc(100% - 24px)" : "40px",
                height: "40px",
                borderRadius: "10px",
                color: isActive ? "#fff" : "var(--text-muted)",
                backgroundColor: isActive ? "rgb(116 36 255)" : "transparent",
                textDecoration: "none",
                transition: "all 0.2s ease",
                padding: isExpanded ? "0 12px" : 0,
                overflow: "hidden",
                whiteSpace: "nowrap",
              }}
            >
              <Icon size={20} style={{ flexShrink: 0 }} />
              {isExpanded && (
                <span
                  style={{
                    fontSize: "14px",
                    fontWeight: 500,
                    opacity: isExpanded ? 1 : 0,
                    transition: "opacity 0.15s ease",
                  }}
                >
                  {label}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </aside>
  );
}
