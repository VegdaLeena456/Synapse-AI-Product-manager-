"use client";

/**
 * Mode Selector — the "modes header" control in the dashboard Header.
 * Renders the REAL modes from GET /modes (no fallback list). Selecting a mode
 * updates the shared mode store, which the Research Hub chat uses.
 */
import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { modesAPI } from "@/lib/api";
import { modeIcon, setMode, useMode, UiMode } from "@/lib/mode-store";

interface BackendMode {
  slug: string;
  name: string;
  icon: string;
  color: string;
  description?: string | null;
}

export function ModeSelector() {
  const [modes, setModes] = useState<UiMode[]>([]);
  const [open, setOpen] = useState(false);
  const activeSlug = useMode();
  const ref = useRef<HTMLDivElement>(null);

  // Load real modes from backend once
  useEffect(() => {
    modesAPI
      .list()
      .then((list: BackendMode[]) => {
        setModes(
          list.map((m) => ({
            slug: m.slug,
            name: m.name,
            icon: modeIcon(m.icon),
            color: m.color,
            description: m.description,
          }))
        );
      })
      .catch((err) => console.error("Failed to load modes:", err));
  }, []);

  // Close menu on outside click
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  // No data yet (or API failed) → render nothing; NEVER show a dummy mode list
  if (modes.length === 0) return null;

  const active = modes.find((m) => m.slug === activeSlug) ?? modes.find((m) => m.slug === "general") ?? modes[0];
  const ActiveIcon = active.icon;

  return (
    <div ref={ref} style={{ position: "relative" }}>
      {/* Pill trigger — matches the other header chips */}
      <button
        onClick={() => setOpen((v) => !v)}
        style={{
          display: "flex",
          alignItems: "center",
          gap: "8px",
          padding: "6px 12px",
          borderRadius: "9999px",
          backgroundColor: "var(--surface-container-low)",
          border: "1px solid var(--border)",
          color: "var(--text)",
          cursor: "pointer",
          transition: "all 0.15s ease",
        }}
        onMouseEnter={(e) => {
          (e.currentTarget as HTMLElement).style.backgroundColor = "var(--surface-container-high)";
        }}
        onMouseLeave={(e) => {
          (e.currentTarget as HTMLElement).style.backgroundColor = "var(--surface-container-low)";
        }}
      >
        <ActiveIcon size={14} style={{ color: active.color }} />
        <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: "12px", fontWeight: 500 }}>
          {active.name}
        </span>
        <ChevronDown
          size={12}
          style={{ color: "var(--text-muted)", transform: open ? "rotate(180deg)" : "none", transition: "transform 0.15s ease" }}
        />
      </button>

      {/* Dropdown menu */}
      {open && (
        <div
          style={{
            position: "absolute",
            right: 0,
            top: "100%",
            marginTop: "6px",
            width: "240px",
            backgroundColor: "var(--surface-container-high)",
            border: "1px solid var(--border)",
            borderRadius: "12px",
            padding: "4px",
            zIndex: 60,
            boxShadow: "0 10px 30px rgba(0,0,0,0.35)",
          }}
        >
          {modes.map((m) => {
            const Icon = m.icon;
            const isActive = m.slug === active.slug;
            return (
              <button
                key={m.slug}
                onClick={() => {
                  setMode(m.slug);
                  setOpen(false);
                }}
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "10px",
                  width: "100%",
                  textAlign: "left",
                  padding: "8px 10px",
                  border: "none",
                  borderRadius: "8px",
                  background: isActive ? `${m.color}1A` : "transparent",
                  color: "var(--text)",
                  cursor: "pointer",
                  transition: "background-color 0.12s ease",
                }}
                onMouseEnter={(e) => {
                  if (!isActive) (e.currentTarget as HTMLElement).style.backgroundColor = "var(--surface-container-highest)";
                }}
                onMouseLeave={(e) => {
                  if (!isActive) (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
                }}
              >
                <div
                  style={{
                    width: "28px",
                    height: "28px",
                    borderRadius: "8px",
                    flexShrink: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: `${m.color}22`,
                  }}
                >
                  <Icon size={14} style={{ color: m.color }} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: "12px", fontWeight: 600 }}>
                    {m.name}
                    {isActive && (
                      <span style={{ marginLeft: "6px", fontFamily: "'JetBrains Mono', monospace", fontSize: "9px", color: m.color }}>
                        ACTIVE
                      </span>
                    )}
                  </div>
                  {m.description && (
                    <div style={{ fontSize: "10px", color: "var(--text-muted)", lineHeight: 1.4, marginTop: "1px" }}>
                      {m.description}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
