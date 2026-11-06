"use client";

/**
 * Project Card — grid/list item for the projects page.
 * Renders ONLY real backend-derived fields:
 *   name, description (if provided), derived status from source count,
 *   source count, and last-updated time. No mock metadata.
 */
import React, { useState } from "react";
import Link from "next/link";
import {
  MoreHorizontal, FileText, Clock
} from "lucide-react";

export interface StitchProject {
  id: string;
  name: string;
  description: string;
  status: "active" | "ready";
  statusLabel: string;
  sourceCount: number;
  updatedTime: string;
}

interface ProjectCardProps {
  project: StitchProject;
  onDelete?: (id: string) => void;
}

export function ProjectCard({ project, onDelete }: ProjectCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const handleMenuClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMenuOpen(!menuOpen);
  };

  return (
    <div
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        borderRadius: "16px",
        backgroundColor: "var(--surface-container-low)",
        backdropFilter: "blur(20px)",
        border: "1px solid var(--border)",
        padding: "24px",
        boxShadow: "0 4px 20px rgba(0, 0, 0, 0.15)",
        transition: "all 0.25s cubic-bezier(0.16, 1, 0.3, 1)",
      }}
      onMouseEnter={e => {
        const el = e.currentTarget as HTMLElement;
        el.style.backgroundColor = "var(--surface-container-high)";
        el.style.boxShadow = "0 8px 30px rgba(148, 125, 255, 0.18)";
        el.style.borderColor = "rgba(148, 125, 255, 0.3)";
        el.style.transform = "translateY(-2px)";
      }}
      onMouseLeave={e => {
        const el = e.currentTarget as HTMLElement;
        el.style.backgroundColor = "var(--surface-container-low)";
        el.style.boxShadow = "0 4px 20px rgba(0, 0, 0, 0.15)";
        el.style.borderColor = "var(--border)";
        el.style.transform = "translateY(0)";
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
        {/* ── Card Header: Status & Menu ─────────────────────────────────── */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {project.status === "active" && (
              <span style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "3px 10px",
                borderRadius: "9999px",
                backgroundColor: "rgba(72, 241, 229, 0.12)",
                color: "var(--secondary)",
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: "11px",
                fontWeight: 600,
                border: "1px solid rgba(72, 241, 229, 0.25)",
              }}>
                {project.statusLabel}
              </span>
            )}

            {project.status === "ready" && (
              <span style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "3px 10px",
                borderRadius: "9999px",
                backgroundColor: "var(--surface-container-high)",
                color: "var(--text)",
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: "11px",
                fontWeight: 500,
                border: "1px solid var(--border)",
              }}>
                <span style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "50%",
                  backgroundColor: "var(--secondary)",
                  boxShadow: "0 0 6px rgba(72, 241, 229, 0.8)",
                }} />
                {project.statusLabel}
              </span>
            )}
          </div>

          {/* More options menu */}
          <div style={{ position: "relative" }}>
            <button
              onClick={handleMenuClick}
              title="Options"
              style={{
                width: "28px",
                height: "28px",
                borderRadius: "8px",
                border: "none",
                backgroundColor: "transparent",
                color: "var(--text-muted)",
                cursor: "pointer",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={e => {
                (e.currentTarget as HTMLElement).style.backgroundColor = "var(--surface-container)";
                (e.currentTarget as HTMLElement).style.color = "var(--text)";
              }}
              onMouseLeave={e => {
                (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
                (e.currentTarget as HTMLElement).style.color = "var(--text-muted)";
              }}
            >
              <MoreHorizontal size={18} />
            </button>

            {menuOpen && (
              <>
                <div style={{ position: "fixed", inset: 0, zIndex: 30 }} onClick={() => setMenuOpen(false)} />
                <div style={{
                  position: "absolute",
                  right: 0,
                  top: "100%",
                  marginTop: "4px",
                  width: "140px",
                  backgroundColor: "var(--surface-container-high)",
                  border: "1px solid var(--border)",
                  borderRadius: "10px",
                  padding: "4px",
                  zIndex: 40,
                  boxShadow: "0 10px 25px rgba(0,0,0,0.3)",
                }}>
                  <Link
                    href={`/projects/${project.id}`}
                    style={{
                      display: "block",
                      padding: "8px 12px",
                      fontSize: "12px",
                      color: "var(--text)",
                      textDecoration: "none",
                      borderRadius: "6px",
                    }}
                    onMouseEnter={e => (e.currentTarget.style.backgroundColor = "var(--surface-container-highest)")}
                    onMouseLeave={e => (e.currentTarget.style.backgroundColor = "transparent")}
                  >
                    Open Hub
                  </Link>
                  <button
                    onClick={() => { setMenuOpen(false); onDelete?.(project.id); }}
                    style={{
                      display: "block",
                      width: "100%",
                      textAlign: "left",
                      padding: "8px 12px",
                      fontSize: "12px",
                      color: "#EF4444",
                      background: "none",
                      border: "none",
                      cursor: "pointer",
                      borderRadius: "6px",
                    }}
                    onMouseEnter={e => (e.currentTarget.style.backgroundColor = "rgba(239, 68, 68, 0.1)")}
                    onMouseLeave={e => (e.currentTarget.style.backgroundColor = "transparent")}
                  >
                    Delete Project
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* ── Title & Description (only real, optional) ───────────────────── */}
        <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
          <Link
            href={`/projects/${project.id}`}
            style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: "18px",
              fontWeight: 600,
              color: "var(--text)",
              letterSpacing: "-0.015em",
              lineHeight: 1.3,
              textDecoration: "none",
              transition: "color 0.15s ease",
            }}
            onMouseEnter={e => (e.currentTarget.style.color = "var(--primary-container)")}
            onMouseLeave={e => (e.currentTarget.style.color = "var(--text)")}
          >
            {project.name}
          </Link>
          {project.description && (
            <p style={{
              fontSize: "13px",
              lineHeight: 1.5,
              color: "var(--text-muted)",
              margin: 0,
              display: "-webkit-box",
              WebkitLineClamp: 2,
              WebkitBoxOrient: "vertical",
              overflow: "hidden",
            }}>
              {project.description}
            </p>
          )}
        </div>

        {/* ── Real Source Stats ──────────────────────────────────────────── */}
        <div style={{ display: "flex", flexDirection: "column", gap: "8px", paddingTop: "4px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontFamily: "'JetBrains Mono', monospace", fontSize: "11px", color: "var(--text-muted)" }}>
            <FileText size={14} style={{ color: "var(--outline)" }} />
            <span>{project.sourceCount} source{project.sourceCount === 1 ? "" : "s"}</span>
          </div>
        </div>
      </div>

      {/* ── Card Footer: Real timestamp ───────────────────────────────────── */}
      <div style={{
        marginTop: "20px",
        paddingTop: "12px",
        display: "flex",
        alignItems: "center",
        justifyContent: "flex-end",
        borderTop: "1px solid var(--border-subtle)",
      }}>
        <span style={{
          display: "flex",
          alignItems: "center",
          gap: "4px",
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: "11px",
          color: "var(--outline)",
        }}>
          <Clock size={12} />
          {project.updatedTime}
        </span>
      </div>
    </div>
  );
}

export function ProjectCardSkeleton() {
  return (
    <div style={{
      borderRadius: "16px",
      border: "1px solid var(--border)",
      backgroundColor: "var(--surface-container-low)",
      padding: "24px",
      height: "220px",
    }}>
      <div className="skeleton" style={{ height: "24px", width: "35%", borderRadius: "12px", marginBottom: "16px" }} />
      <div className="skeleton" style={{ height: "20px", width: "80%", marginBottom: "10px" }} />
      <div className="skeleton" style={{ height: "14px", width: "60%", marginBottom: "20px" }} />
      <div className="skeleton" style={{ height: "20px", width: "50%" }} />
    </div>
  );
}
