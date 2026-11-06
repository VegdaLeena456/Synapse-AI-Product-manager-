"use client";

import { useSyncExternalStore } from "react";
import { useTheme } from "next-themes";
import { Moon, Sun, Bell, Search, Brain, Zap, User, PanelLeftClose, PanelLeft } from "lucide-react";
import Link from "next/link";
import { Show, SignInButton, UserButton } from "@clerk/nextjs";

interface HeaderProps {
  actions?: React.ReactNode;
  onSearchClick?: () => void;
  onToggleSidebar?: () => void;
  sidebarOpen?: boolean;
}

const emptySubscribe = () => () => {};

export function Header({ actions, onSearchClick, onToggleSidebar, sidebarOpen = true }: HeaderProps) {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = useSyncExternalStore(emptySubscribe, () => true, () => false);

  return (
    <header style={{
      position: "sticky",
      top: 0,
      zIndex: 50,
      height: "64px",
      width: "100%",
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      padding: "0 16px 0 12px",
      borderBottom: "1px solid var(--border)",
      backgroundColor: "var(--surface-container-lowest)",
      backdropFilter: "blur(20px)",
      WebkitBackdropFilter: "blur(20px)",
      transition: "background-color 0.2s ease, border-color 0.2s ease",
      flexShrink: 0,
    }}>
      {/* ── Left: Toggle + Brand ─────────────────────────────────────── */}
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
        
        {/* Sidebar Toggle Button */}
        <button
          onClick={onToggleSidebar}
          title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
          style={{
            width: "36px",
            height: "36px",
            borderRadius: "10px",
            backgroundColor: "transparent",
            border: "1px solid transparent",
            color: "var(--text-muted)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.backgroundColor = "var(--surface-container-low)";
            (e.currentTarget as HTMLElement).style.color = "var(--text)";
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
            (e.currentTarget as HTMLElement).style.color = "var(--text-muted)";
          }}
        >
          {sidebarOpen ? <PanelLeftClose size={18} /> : <PanelLeft size={18} />}
        </button>

        {/* Logo + Name */}
        <Link href="/projects" style={{ display: "flex", alignItems: "center", gap: "10px", textDecoration: "none" }}>
          <div style={{
            width: "34px",
            height: "34px",
            borderRadius: "10px",
            background: "linear-gradient(135deg, #cabeff 0%, #947dff 50%, #48f1e5 100%)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: "0 0 14px rgba(148, 125, 255, 0.35)",
          }}>
            <Brain size={18} color="#2b0088" />
          </div>
          <span style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: "17px",
            fontWeight: 700,
            color: "var(--text)",
            letterSpacing: "-0.02em",
          }}>
            Synapse AI
          </span>
        </Link>

        <span style={{
          padding: "2px 8px",
          borderRadius: "9999px",
          backgroundColor: "var(--surface-container-high)",
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: "11px",
          fontWeight: 600,
          color: "var(--secondary)",
          border: "1px solid rgba(72, 241, 229, 0.2)",
        }}>
          v2.4 Live
        </span>
      </div>

      {/* ── Center Search ─────────────────────────────────────────────── */}
      <div style={{ flex: 1, maxWidth: "480px", margin: "0 16px" }}>
        <div
          onClick={onSearchClick}
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            padding: "8px 14px",
            borderRadius: "12px",
            backgroundColor: "var(--surface-container-low)",
            border: "1px solid var(--border)",
            color: "var(--text-muted)",
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
        >
          <Search size={16} style={{ color: "var(--outline)" }} />
          <span style={{ fontSize: "13px", color: "var(--text-muted)", flex: 1, userSelect: "none" }}>
            Search projects, notebooks, papers...
          </span>
          <kbd style={{
            padding: "2px 6px",
            borderRadius: "6px",
            backgroundColor: "var(--surface-container-high)",
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: "10px",
            fontWeight: 600,
            color: "var(--text-muted)",
            border: "1px solid var(--border)",
          }}>
            ⌘K
          </kbd>
        </div>
      </div>

      {/* ── Right Side ────────────────────────────────────────────────── */}
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexShrink: 0 }}>
        {actions}

        {/* Compute badge */}
        <div style={{
          display: "flex",
          alignItems: "center",
          gap: "6px",
          padding: "5px 12px",
          borderRadius: "9999px",
          backgroundColor: "var(--surface-container-low)",
          border: "1px solid var(--border)",
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: "11px",
        }}>
          <Zap size={14} color="var(--secondary)" />
          <span style={{ color: "var(--text)", fontWeight: 600 }}>42.8k</span>
          <span style={{ color: "var(--outline)" }}>/ 100k</span>
        </div>

        {/* Theme toggle */}
        {mounted && (
          <button
            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
            title="Toggle theme"
            style={{
              width: "36px",
              height: "36px",
              borderRadius: "10px",
              backgroundColor: "var(--surface-container-low)",
              border: "1px solid var(--border)",
              color: "var(--text)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "pointer",
            }}
          >
            {resolvedTheme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        )}

        {/* Notifications */}
        <button
          title="Notifications"
          style={{
            position: "relative",
            width: "36px",
            height: "36px",
            borderRadius: "10px",
            backgroundColor: "var(--surface-container-low)",
            border: "1px solid var(--border)",
            color: "var(--text)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
          }}
        >
          <Bell size={16} />
          <span style={{
            position: "absolute",
            top: "8px",
            right: "8px",
            width: "7px",
            height: "7px",
            borderRadius: "50%",
            backgroundColor: "var(--secondary)",
          }} />
        </button>

        {/* Clerk Auth */}
        <div style={{ display: "flex", alignItems: "center" }}>
          <Show when="signed-in">
            <UserButton
              appearance={{
                elements: {
                  avatarBox: { width: "34px", height: "34px", borderRadius: "50%" },
                },
              }}
            />
          </Show>
          <Show when="signed-out">
            <SignInButton mode="modal">
              <button style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "6px 14px",
                borderRadius: "10px",
                backgroundColor: "var(--primary-container)",
                color: "var(--on-primary-container)",
                border: "none",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
              }}>
                <User size={14} />
                <span>Sign In</span>
              </button>
            </SignInButton>
          </Show>
        </div>
      </div>
    </header>
  );
}