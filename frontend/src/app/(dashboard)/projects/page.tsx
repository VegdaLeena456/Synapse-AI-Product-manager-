"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import {
  Plus, Search, Layers, Cpu,
  LayoutGrid, List, Terminal,
  Server, HardDrive
} from "lucide-react";
import { ProjectCard, ProjectCardSkeleton, StitchProject } from "@/components/projects/project-card";
import { CreateProjectModal } from "@/components/projects/create-project-modal";
import { projectsAPI } from "@/lib/api";

type TabFilter = "all" | "recent";

const DOCS_URL =
  process.env.NEXT_PUBLIC_DOCS_URL ||
  (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8000/docs" : "");

function formatTimeAgo(isoString: string): string {
  if (!isoString) return "Recently";
  const diff = Math.max(0, Date.now() - new Date(isoString).getTime());
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `Updated ${minutes} mins ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Updated ${hours} hours ago`;
  const days = Math.floor(hours / 24);
  return `Updated ${days} days ago`;
}

function mapBackendProjectToStitch(p: any): StitchProject {
  return {
    id: p.id,
    name: p.name,
    // Real description — nothing invented when empty
    description: p.description || "",
    // Derived from REAL source count
    status: p.source_count > 0 ? "ready" : "active",
    statusLabel: p.source_count > 0 ? "Ready" : "No sources",
    sourceCount: p.source_count || 0,
    updatedTime: formatTimeAgo(p.updated_at || p.created_at),
  };
}

export default function ProjectsPage() {
  const [projects, setProjects] = useState<StitchProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [isGridView, setIsGridView] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  // Fetch real projects from backend API
  const fetchProjects = useCallback(async () => {
    try {
      setLoading(true);
      const data = await projectsAPI.list();
      const mapped = data.map((p) => mapBackendProjectToStitch(p));
      setProjects(mapped);
    } catch (err) {
      console.error("Failed to load projects from backend:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  // Keyboard shortcut listener: Cmd+N / Ctrl+N for new project
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setModalOpen(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const handleDelete = async (id: string) => {
    try {
      await projectsAPI.delete(id);
      setProjects(prev => prev.filter(p => p.id !== id));
    } catch (err) {
      console.error("Failed to delete project on backend:", err);
    }
  };

  const handleCreateProject = async (data: { name: string; description?: string; color: string; icon: string }) => {
    try {
      const created = await projectsAPI.create(data);
      const newCard = mapBackendProjectToStitch(created);
      setProjects(prev => [newCard, ...prev]);
      setModalOpen(false);
    } catch (err) {
      console.error("Failed to create project on backend:", err);
      throw err;
    }
  };

  // Filtered projects
  const filteredProjects = useMemo(() => {
    return projects.filter(p => {
      if (activeTab === "recent" && !p.updatedTime.includes("min") && !p.updatedTime.includes("hour")) return false;

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesName = p.name.toLowerCase().includes(query);
        const matchesDesc = p.description.toLowerCase().includes(query);
        if (!matchesName && !matchesDesc) return false;
      }
      return true;
    });
  }, [projects, activeTab, searchQuery]);

  // Calculate live telemetry numbers
  const totalSources = useMemo(() => {
    return projects.reduce((acc, p) => acc + p.sourceCount, 0);
  }, [projects]);

  return (
    <div style={{ display: "flex", flexDirection: "column", position: "relative" }}>
      {/* Main Content Area with Ambient Photonic Glows */}
      <main style={{
        position: "relative",
        flex: 1,
        padding: "36px 40px 60px",
        maxWidth: "1500px",
        width: "100%",
        margin: "0 auto",
        overflow: "hidden",
      }}>
        {/* Ambient photonic diffuse gradients */}
        <div style={{
          position: "absolute",
          top: "-96px",
          left: "25%",
          width: "384px",
          height: "384px",
          borderRadius: "50%",
          backgroundColor: "rgba(202, 190, 255, 0.08)",
          filter: "blur(120px)",
          pointerEvents: "none",
        }} />
        <div style={{
          position: "absolute",
          top: "32px",
          right: "40px",
          width: "320px",
          height: "320px",
          borderRadius: "50%",
          backgroundColor: "rgba(72, 241, 229, 0.05)",
          filter: "blur(100px)",
          pointerEvents: "none",
        }} />

        {/* ── Context & Telemetry Header Area ────────────────────────────── */}
        <div style={{ position: "relative", zIndex: 10, display: "flex", flexDirection: "column", gap: "24px", marginBottom: "32px" }}>
          
          {/* Breadcrumb badge & Telemetry Summary Badges */}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "16px" }}>
            {/* Breadcrumb badge */}
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <span style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: "11px",
                color: "var(--secondary)",
                letterSpacing: "0.1em",
                textTransform: "uppercase",
                backgroundColor: "var(--surface-container-high)",
                padding: "4px 10px",
                borderRadius: "6px",
                fontWeight: 600,
              }}>
                Workspace
              </span>
              <span style={{ color: "var(--outline)", fontSize: "12px" }}>/</span>
              <span style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: "11px",
                color: "var(--text-muted)",
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                fontWeight: 500,
              }}>
                Projects
              </span>
            </div>

            {/* Telemetry Summary Badges */}
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              <div style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "6px 14px",
                borderRadius: "8px",
                backgroundColor: "var(--surface-container-low)",
                border: "1px solid var(--border)",
              }}>
                <span style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "50%",
                  backgroundColor: "var(--secondary)",
                  boxShadow: "0 0 6px rgba(72, 241, 229, 0.8)",
                  animation: "pulse 1.5s infinite",
                }} />
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "12px", color: "var(--text)", fontWeight: 500 }}>
                  {projects.length} Active Projects
                </span>
              </div>

              <div style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "6px 14px",
                borderRadius: "8px",
                backgroundColor: "var(--surface-container-low)",
                border: "1px solid var(--border)",
              }}>
                <Layers size={14} color="var(--primary)" />
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "12px", color: "var(--text)", fontWeight: 500 }}>
                  {totalSources > 0 ? `${totalSources} Indexed Sources` : "Ready for Ingestion"}
                </span>
              </div>

              <div style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "6px 14px",
                borderRadius: "8px",
                backgroundColor: "var(--surface-container-low)",
                border: "1px solid var(--border)",
              }}>
                <Cpu size={14} color="var(--tertiary)" />
                <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: "12px", color: "var(--text)", fontWeight: 500 }}>
                  pgvector semantic search
                </span>
              </div>
            </div>
          </div>

          {/* Title & Main CTA Bar */}
          <div style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: "20px" }}>
            <div style={{ maxWidth: "680px" }}>
              <h1 style={{
                fontFamily: "'Space Grotesk', sans-serif",
                fontSize: "36px",
                fontWeight: 700,
                color: "var(--text)",
                letterSpacing: "-0.03em",
                lineHeight: 1.2,
                margin: "0 0 8px",
              }}>
                Your Projects
              </h1>
              <p style={{
                fontSize: "15px",
                lineHeight: 1.6,
                color: "var(--text-muted)",
                margin: 0,
              }}>
                Manage your research workspaces — upload sources, chat with cited answers, and generate study artifacts.
              </p>
            </div>

            {/* Primary Action Button */}
            <button
              id="new-project-btn"
              onClick={() => setModalOpen(true)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "10px",
                padding: "12px 24px",
                borderRadius: "14px",
                backgroundColor: "var(--primary-container)",
                color: "var(--on-primary-container)",
                fontFamily: "'Space Grotesk', sans-serif",
                fontSize: "15px",
                fontWeight: 600,
                border: "none",
                cursor: "pointer",
                boxShadow: "0 0 28px -4px rgba(148, 125, 255, 0.45)",
                transition: "all 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
              }}
              onMouseEnter={e => {
                const el = e.currentTarget as HTMLElement;
                el.style.boxShadow = "0 0 36px 0px rgba(148, 125, 255, 0.65)";
                el.style.filter = "brightness(1.1)";
                el.style.transform = "translateY(-1px)";
              }}
              onMouseLeave={e => {
                const el = e.currentTarget as HTMLElement;
                el.style.boxShadow = "0 0 28px -4px rgba(148, 125, 255, 0.45)";
                el.style.filter = "none";
                el.style.transform = "translateY(0)";
              }}
            >
              <Plus size={20} />
              <span>Create New Project</span>
            </button>
          </div>

          {/* Filter Tabs, Search & View Controls */}
          <div style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
            paddingTop: "12px",
          }}>
            {/* Filter Tabs */}
            <div style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "4px",
              borderRadius: "12px",
              backgroundColor: "var(--surface-container-lowest)",
              border: "1px solid var(--border)",
            }}>
              {(
                [
                  { id: "all", label: "All Projects", count: projects.length },
                  { id: "recent", label: "Recent", count: projects.filter(p => p.updatedTime.includes("min") || p.updatedTime.includes("hour")).length },
                ] as const
              ).map(tab => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    onClick={() => setActiveTab(tab.id)}
                    style={{
                      padding: "6px 14px",
                      borderRadius: "8px",
                      border: "none",
                      backgroundColor: isActive ? "var(--surface-container-high)" : "transparent",
                      color: isActive ? "var(--text)" : "var(--text-muted)",
                      fontFamily: "'JetBrains Mono', monospace",
                      fontSize: "12px",
                      fontWeight: 500,
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                      display: "flex",
                      alignItems: "center",
                      gap: "6px",
                    }}
                  >
                    <span>{tab.label}</span>
                    <span style={{
                      color: isActive ? "var(--secondary)" : "var(--outline)",
                      fontSize: "11px",
                    }}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Search Input, Sort & View Modes */}
            <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
              {/* Search input */}
              <div style={{ position: "relative", width: "240px" }}>
                <Search size={14} style={{
                  position: "absolute",
                  left: "10px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  color: "var(--outline)",
                }} />
                <input
                  id="projects-search-input"
                  type="text"
                  placeholder="Filter cards..."
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                  style={{
                    width: "100%",
                    padding: "7px 12px 7px 32px",
                    borderRadius: "10px",
                    border: "1px solid var(--border)",
                    backgroundColor: "var(--surface-container-low)",
                    color: "var(--text)",
                    fontSize: "12px",
                    outline: "none",
                  }}
                />
              </div>

              {/* View Toggle */}
              <div style={{
                display: "flex",
                alignItems: "center",
                padding: "3px",
                borderRadius: "10px",
                backgroundColor: "var(--surface-container-lowest)",
                border: "1px solid var(--border)",
              }}>
                <button
                  onClick={() => setIsGridView(true)}
                  title="Grid View"
                  style={{
                    width: "30px",
                    height: "30px",
                    borderRadius: "7px",
                    border: "none",
                    backgroundColor: isGridView ? "var(--surface-container-high)" : "transparent",
                    color: isGridView ? "var(--secondary)" : "var(--text-muted)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                >
                  <LayoutGrid size={16} />
                </button>
                <button
                  onClick={() => setIsGridView(false)}
                  title="List View"
                  style={{
                    width: "30px",
                    height: "30px",
                    borderRadius: "7px",
                    border: "none",
                    backgroundColor: !isGridView ? "var(--surface-container-high)" : "transparent",
                    color: !isGridView ? "var(--secondary)" : "var(--text-muted)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                  }}
                >
                  <List size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* ── Responsive Grid of Project Cards ───────────────────────────── */}
        {loading ? (
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(360px, 1fr))",
            gap: "24px",
          }}>
            {[1, 2, 3, 4, 5, 6].map(i => (
              <ProjectCardSkeleton key={i} />
            ))}
          </div>
        ) : filteredProjects.length === 0 ? (
          <div style={{
            backgroundColor: "var(--surface-container-low)",
            borderRadius: "16px",
            border: "1px solid var(--border)",
            padding: "64px 20px",
            textAlign: "center",
          }}>
            <div style={{
              width: "48px",
              height: "48px",
              borderRadius: "50%",
              backgroundColor: "var(--surface-container-high)",
              color: "var(--text-muted)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 16px",
            }}>
              <Search size={22} />
            </div>
            <h3 style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: "18px", fontWeight: 600, color: "var(--text)", margin: "0 0 6px" }}>
              No matching projects
            </h3>
            <p style={{ fontSize: "14px", color: "var(--text-muted)", margin: "0 0 20px" }}>
              Try adjusting your filter query or create a new workspace in your database.
            </p>
            <button
              onClick={() => setModalOpen(true)}
              style={{
                padding: "8px 18px",
                borderRadius: "10px",
                backgroundColor: "var(--primary-container)",
                color: "var(--on-primary-container)",
                border: "none",
                fontWeight: 600,
                cursor: "pointer",
                fontSize: "13px",
              }}
            >
              + Create New Project
            </button>
          </div>
        ) : (
          <div style={{
            display: "grid",
            gridTemplateColumns: isGridView
              ? "repeat(auto-fill, minmax(360px, 1fr))"
              : "1fr",
            gap: "24px",
          }}>
            {filteredProjects.map(project => (
              <ProjectCard
                key={project.id}
                project={project}
                onDelete={handleDelete}
              />
            ))}
          </div>
        )}

        {/* ── Infrastructure & Storage Dock at Bottom ─────────────────────── */}
        <div style={{
          marginTop: "48px",
          padding: "20px 24px",
          borderRadius: "16px",
          backgroundColor: "var(--surface-container-low)",
          border: "1px solid var(--border)",
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
          boxShadow: "0 4px 16px rgba(0,0,0,0.12)",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div style={{
              width: "42px",
              height: "42px",
              borderRadius: "12px",
              backgroundColor: "var(--surface-container-highest)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "var(--secondary)",
              flexShrink: 0,
            }}>
              <Server size={22} />
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: "14px", fontWeight: 600, color: "var(--text)" }}>
                  Supabase PostgreSQL 17 + pgvector Active
                </span>
                <span style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "50%",
                  backgroundColor: "var(--secondary)",
                  boxShadow: "0 0 8px rgba(72, 241, 229, 0.9)",
                }} />
              </div>
              <p style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: "12px",
                color: "var(--outline)",
                margin: "2px 0 0",
              }}>
                PostgreSQL 17 • pgvector HNSW index • connected to your backend API
              </p>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            {DOCS_URL && (
              <button
                onClick={() => window.open(DOCS_URL, "_blank")}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "8px 16px",
                  borderRadius: "10px",
                  backgroundColor: "var(--surface-container-high)",
                  border: "1px solid var(--border)",
                  color: "var(--text)",
                  fontSize: "13px",
                  fontWeight: 500,
                  cursor: "pointer",
                }}
              >
                <Terminal size={15} />
                <span>API Swagger Docs</span>
              </button>
            )}
            <button
              onClick={() => fetchProjects()}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 16px",
                borderRadius: "10px",
                backgroundColor: "var(--surface-container-highest)",
                border: "1px solid rgba(72, 241, 229, 0.2)",
                color: "var(--secondary)",
                fontSize: "13px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              <HardDrive size={15} />
              <span>Refresh DB</span>
            </button>
          </div>
        </div>
      </main>

      {/* Create Project Modal */}
      <CreateProjectModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onSubmit={handleCreateProject}
      />
    </div>
  );
}
