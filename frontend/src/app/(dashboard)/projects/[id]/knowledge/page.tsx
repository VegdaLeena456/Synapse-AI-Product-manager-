"use client";

/**
 * Project-Specific Knowledge Base Page
 * Dedicated knowledge repository for an individual project workspace:
 * - Scoped to this project's documents, vector chunks, and pgvector embeddings
 * - Live stats for this project
 * - Filter by source type and status
 * - View/open actual document text and chunks via SourcePreviewModal
 * - Add new sources using the Figma-aligned AddSourceModal
 * - Bulk actions (Reprocess, Delete)
 */

import { useState, useMemo, useEffect, useCallback, use } from "react";
import Link from "next/link";
import {
  FileText, Globe, Video, StickyNote, Search, Filter,
  Trash2, RefreshCw, Plus, CheckSquare, Square,
  Download, Eye, AlertCircle, CheckCircle2, Clock,
  Layers, Database, ExternalLink, X, Loader2, ArrowLeft,
  Image as ImageIcon, ArrowRight
} from "lucide-react";
import { FigmaIcon } from "@/components/icons/figma-icon";
import { projectsAPI, sourcesAPI } from "@/lib/api";
import { AddSourceModal } from "@/components/research/add-source-modal";
import { SourcePreviewModal } from "@/components/research/source-preview-modal";

interface KnowledgeItem {
  id: string;
  name: string;
  type: string;
  status: string;
  chunk_count: number;
  file_size_bytes?: number;
  storage_path?: string;
  error_message?: string;
  created_at: string;
  metadata?: any;
}

const TYPE_CONFIG: Record<string, { icon: React.ElementType; color: string; label: string }> = {
  pdf: { icon: FileText, color: "#EF4444", label: "PDF" },
  docx: { icon: FileText, color: "#3B82F6", label: "DOCX" },
  url: { icon: Globe, color: "#0D9488", label: "Website" },
  youtube: { icon: Video, color: "#DC2626", label: "YouTube" },
  text: { icon: StickyNote, color: "#D97706", label: "Note" },
  document: { icon: FileText, color: "#A855F7", label: "Doc" },
  image: { icon: ImageIcon, color: "#0EA5E9", label: "Image (OCR)" },
  figma: { icon: FigmaIcon, color: "#A259FF", label: "Figma" },
};

function formatBytes(bytes?: number): string {
  if (!bytes || bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

export default function ProjectKnowledgePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id: projectId } = use(params);

  const [project, setProject] = useState<{ id: string; name: string; description?: string } | null>(null);
  const [sources, setSources] = useState<KnowledgeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [previewItem, setPreviewItem] = useState<KnowledgeItem | null>(null);
  const [isProcessingBulk, setIsProcessingBulk] = useState(false);

  // Load project & sources
  const loadData = useCallback(async (silent = false) => {
    try {
      if (!silent) setLoading(true); // Only show the big spinner if not silent

      const [projData, sourcesData] = await Promise.all([
        projectsAPI.get(projectId),
        sourcesAPI.list(projectId),
      ]);
      setProject(projData);
      setSources(sourcesData || []);
    } catch (err) {
      console.error("Failed to load project knowledge base:", err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

    // ── Sync selections with localStorage ──
  useEffect(() => {
    if (loading) return; // Don't overwrite while initially loading

    const saved = localStorage.getItem(`kb_selected_${projectId}`);
    
    // If there is no saved selection yet, default to selecting all "ready" sources
    if (!saved && sources.length > 0) {
      const readyIds = sources.filter((s) => s.status === "ready").map((s) => s.id);
      setSelectedIds(new Set(readyIds));
      localStorage.setItem(`kb_selected_${projectId}`, JSON.stringify(readyIds));
    } else if (saved) {
      // Load existing saved selection
      try {
        setSelectedIds(new Set(JSON.parse(saved)));
      } catch (e) {
        console.error("Failed to parse saved selections", e);
      }
    }
  }, [loading, sources.length, projectId]); // Only run when loading finishes

  // Save to localStorage whenever user toggles a checkbox
  useEffect(() => {
    if (!loading) {
      localStorage.setItem(`kb_selected_${projectId}`, JSON.stringify(Array.from(selectedIds)));
    }
  }, [selectedIds, projectId, loading]);

  // Filtered items
  const filteredSources = useMemo(() => {
    return sources.filter((item) => {
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesName = item.name.toLowerCase().includes(query);
        const matchesType = item.type.toLowerCase().includes(query);
        if (!matchesName && !matchesType) return false;
      }
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      return true;
    });
  }, [sources, searchQuery, typeFilter, statusFilter]);

  // Telemetry stats
  const stats = useMemo(() => {
    const total = sources.length;
    const ready = sources.filter((s) => s.status === "ready").length;
    const processing = sources.filter((s) => s.status === "processing").length;
    const totalChunks = sources.reduce((acc, s) => acc + (s.chunk_count || 0), 0);
    const totalBytes = sources.reduce((acc, s) => acc + (s.file_size_bytes || 0), 0);
    return { total, ready, processing, totalChunks, totalBytes };
  }, [sources]);

  // Selection
  const allFilteredSelected =
    filteredSources.length > 0 && filteredSources.every((s) => selectedIds.has(s.id));

  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredSources.map((s) => s.id)));
    }
  };

  const handleToggleOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Row delete
  const handleDeleteOne = async (sourceId: string) => {
    if (!confirm("Are you sure you want to delete this source?")) return;
    try {
      await sourcesAPI.delete(projectId, sourceId);
      setSources((prev) => prev.filter((s) => s.id !== sourceId));
      setSelectedIds((prev) => {
        const next = new Set(prev);
        next.delete(sourceId);
        return next;
      });
    } catch (err) {
      console.error("Failed to delete source:", err);
    }
  };

  // Bulk actions
  const handleDeleteSelected = async () => {
    if (!confirm(`Are you sure you want to delete ${selectedIds.size} sources?`)) return;
    for (const id of Array.from(selectedIds)) {
      try {
        await sourcesAPI.delete(projectId, id);
      } catch (err) {
        console.error("Failed to delete source:", id, err);
      }
    }
    setSources((prev) => prev.filter((s) => !selectedIds.has(s.id)));
    setSelectedIds(new Set());
  };

  const handleReprocessSelected = async () => {
    setIsProcessingBulk(true);
    for (const id of Array.from(selectedIds)) {
      try {
        await sourcesAPI.reprocess(projectId, id);
      } catch (err) {
        console.error("Failed to reprocess source:", id, err);
      }
    }
    setIsProcessingBulk(false);
    loadData();
  };

  // ── Auto-Polling for Processing Sources ──
  useEffect(() => {
    // Check if any source is currently uploading, pending, or processing
    const hasActiveSources = sources.some(
      (s) => s.status === "processing" || s.status === "pending" || s.status === "uploading"
    );

    if (!hasActiveSources) return;

    const interval = setInterval(() => {
      // Silent refresh so the whole page doesn't flash the loading spinner
      const silentRefresh = async () => {
        try {
          const sourcesData = await sourcesAPI.list(projectId);
          setSources(sourcesData || []);
        } catch (err) {
          console.error("Polling error:", err);
        }
      };
      silentRefresh();
    }, 3000); // Poll every 3 seconds

    return () => clearInterval(interval);
  }, [sources, projectId]);

  return (
    <div style={{ padding: "32px 40px 60px", maxWidth: "1690px", width: "100%", margin: "0 auto" }}>
      {/* ── Breadcrumb & Top Bar ────────────────────────────────────────── */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "20px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Link
            href="/projects"
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: "11px",
              color: "var(--text-muted)",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              textDecoration: "none",
            }}
          >
            Projects
          </Link>
          <span style={{ color: "var(--outline)", fontSize: "12px" }}>/</span>
          <span
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: "11px",
              color: "var(--secondary)",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              fontWeight: 600,
            }}
          >
            {project?.name || "Project"}
          </span>
          <span style={{ color: "var(--outline)", fontSize: "12px" }}>/</span>
          <span
            style={{
              fontFamily: "'JetBrains Mono', monospace",
              fontSize: "11px",
              color: "var(--primary)",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              fontWeight: 600,
            }}
          >
            Knowledge Base
          </span>
        </div>

        {/* Return to Research Hub Button */}
        <Link
          href={`/projects/${projectId}`}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "8px",
            padding: "8px 16px",
            borderRadius: "10px",
            backgroundColor: "var(--surface-container-high)",
            border: "1px solid var(--border)",
            color: "var(--text)",
            fontSize: "13px",
            fontWeight: 500,
            textDecoration: "none",
            transition: "all 0.15s ease",
          }}
        >
          <ArrowLeft size={15} />
          <span>Back to Research Hub</span>
        </Link>
      </div>

      {/* ── Title & Actions Header ───────────────────────────────────────── */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", marginBottom: "28px", flexWrap: "wrap", gap: "16px" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <h1
              style={{
                fontFamily: "'Space Grotesk', sans-serif",
                fontSize: "30px",
                fontWeight: 700,
                color: "var(--text)",
                margin: 0,
                letterSpacing: "-0.02em",
              }}
            >
              {project?.name || "Project"} Knowledge Base
            </h1>
            <span
              style={{
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: "12px",
                fontWeight: 600,
                color: "var(--secondary)",
                backgroundColor: "var(--surface-container-high)",
                border: "1px solid var(--border)",
                padding: "3px 10px",
                borderRadius: "8px",
              }}
            >
              {sources.length} Sources
            </span>
          </div>
          <p style={{ fontSize: "14px", color: "var(--text-muted)", margin: "6px 0 0" }}>
            Manage and inspect all documents, text notes, web scrapes, and pgvector embeddings for this workspace.
          </p>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <button
            onClick={() => setIsAddModalOpen(true)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 20px",
              borderRadius: "10px",
              border: "none",
              backgroundColor: "var(--primary-container)",
              color: "var(--on-primary-container)",
              fontSize: "14px",
              fontWeight: 600,
              cursor: "pointer",
              boxShadow: "0 0 24px rgba(124, 92, 252, 0.4)",
              transition: "all 0.15s ease",
            }}
          >
            <Plus size={16} />
            <span>Add Source</span>
          </button>
          <button
            onClick={() => loadData()}
            disabled={loading}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "10px 16px",
              borderRadius: "10px",
              border: "1px solid var(--border)",
              backgroundColor: "var(--surface)",
              color: "var(--text)",
              fontSize: "13px",
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            <RefreshCw size={14} className={loading ? "animate-spin" : ""} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* ── Telemetry Stats Grid ─────────────────────────────────────────── */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
          gap: "16px",
          marginBottom: "28px",
        }}
      >
        <div
          style={{
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "14px",
            padding: "20px",
            display: "flex",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "10px",
              background: "rgba(124, 58, 237, 0.12)",
              color: "#7C3AED",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Database size={22} />
          </div>
          <div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>Total Sources</div>
            <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--text)" }}>{stats.total}</div>
          </div>
        </div>

        <div
          style={{
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "14px",
            padding: "20px",
            display: "flex",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "10px",
              background: "rgba(16, 185, 129, 0.12)",
              color: "#10B981",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <CheckCircle2 size={22} />
          </div>
          <div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>Ready & Indexed</div>
            <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--text)" }}>{stats.ready}</div>
          </div>
        </div>

        <div
          style={{
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "14px",
            padding: "20px",
            display: "flex",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "10px",
              background: "rgba(245, 158, 11, 0.12)",
              color: "#F59E0B",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Layers size={22} />
          </div>
          <div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>Vector Chunks</div>
            <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--text)" }}>{stats.totalChunks}</div>
          </div>
        </div>

        <div
          style={{
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
            borderRadius: "14px",
            padding: "20px",
            display: "flex",
            alignItems: "center",
            gap: "16px",
          }}
        >
          <div
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "10px",
              background: "rgba(8, 145, 178, 0.12)",
              color: "#0891B2",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Clock size={22} />
          </div>
          <div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>Total Storage</div>
            <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--text)" }}>{formatBytes(stats.totalBytes)}</div>
          </div>
        </div>
      </div>

      {/* ── Filters & Search Toolbar ────────────────────────────────────── */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
          marginBottom: "20px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", flex: 1 }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              padding: "8px 14px",
              borderRadius: "10px",
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
              minWidth: "260px",
            }}
          >
            <Search size={16} color="var(--text-muted)" />
            <input
              type="text"
              placeholder="Search documents or notes..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                border: "none",
                background: "transparent",
                color: "var(--text)",
                fontSize: "13px",
                outline: "none",
                width: "100%",
              }}
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--text-muted)", padding: 0 }}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            style={{
              padding: "8px 12px",
              borderRadius: "10px",
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
              color: "var(--text)",
              fontSize: "13px",
              outline: "none",
              cursor: "pointer",
            }}
          >
            <option value="all">All Types</option>
            <option value="figma">Figma Designs</option>
            <option value="pdf">PDF Documents</option>
            <option value="docx">Word DOCX</option>
            <option value="document">Other Docs (PPT/XLSX/HTML/…)</option>
            <option value="image">Images (OCR)</option>
            <option value="url">Websites</option>
            <option value="youtube">YouTube Videos</option>
            <option value="text">Notes & Texts</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            style={{
              padding: "8px 12px",
              borderRadius: "10px",
              backgroundColor: "var(--surface)",
              border: "1px solid var(--border)",
              color: "var(--text)",
              fontSize: "13px",
              outline: "none",
              cursor: "pointer",
            }}
          >
            <option value="all">All Statuses</option>
            <option value="ready">Ready</option>
            <option value="processing">Processing</option>
            <option value="failed">Failed</option>
          </select>
        </div>

        {selectedIds.size > 0 && (
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>
              {selectedIds.size} selected
            </span>

            <button
              onClick={handleReprocessSelected}
              disabled={isProcessingBulk}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                borderRadius: "8px",
                backgroundColor: "var(--surface)",
                border: "1px solid var(--border)",
                color: "var(--text)",
                fontSize: "12px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <RefreshCw size={13} className={isProcessingBulk ? "animate-spin" : ""} />
              <span>Reprocess</span>
            </button>

            <button
              onClick={handleDeleteSelected}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "7px 12px",
                borderRadius: "8px",
                backgroundColor: "rgba(239, 68, 68, 0.1)",
                border: "1px solid rgba(239, 68, 68, 0.25)",
                color: "#EF4444",
                fontSize: "12px",
                fontWeight: 500,
                cursor: "pointer",
              }}
            >
              <Trash2 size={13} />
              <span>Delete</span>
            </button>
          </div>
        )}
      </div>

      {/* ── Table Container ─────────────────────────────────────────────── */}
      <div
        style={{
          backgroundColor: "var(--surface)",
          borderRadius: "14px",
          border: "1px solid var(--border)",
          overflow: "hidden",
        }}
      >
        {/* Loading state */}
        {loading ? (
          <div style={{ padding: "64px 20px", textAlign: "center" }}>
            <div
              style={{
                width: "28px",
                height: "28px",
                margin: "0 auto 16px",
                border: "3px solid rgba(124, 92, 252, 0.2)",
                borderTopColor: "var(--primary, #7C5CFC)",
                borderRadius: "50%",
                animation: "spin 0.8s linear infinite",
              }}
            />
            <h3 style={{ fontSize: "16px", fontWeight: 600, color: "var(--text)", margin: "0 0 6px" }}>
              Loading Knowledge Base...
            </h3>
            <p style={{ fontSize: "13px", color: "var(--text-muted)", margin: 0 }}>
              Querying PostgreSQL for ingested sources and chunks across projects.
            </p>
          </div>
        ) : filteredSources.length === 0 ? (
          <div style={{ padding: "64px 20px", textAlign: "center" }}>
            <div
              style={{
                width: "56px",
                height: "56px",
                borderRadius: "50%",
                backgroundColor: "var(--surface-container-high)",
                color: "var(--text-muted)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                margin: "0 auto 16px",
              }}
            >
              <Database size={28} />
            </div>
            <h3 style={{ fontSize: "18px", fontWeight: 700, color: "var(--text)", margin: "0 0 8px" }}>
              {sources.length === 0 ? "No sources in this project yet" : "No matching sources found"}
            </h3>
            <p style={{ fontSize: "14px", color: "var(--text-muted)", margin: "0 auto 24px", maxWidth: "420px", lineHeight: 1.5 }}>
              {sources.length === 0
                ? "Upload PDFs, Word documents, YouTube videos, websites, or paste research notes to build this workspace's knowledge base."
                : "No sources match your current filter settings. Try clearing your search query."}
            </p>
            {sources.length === 0 && (
              <button
                onClick={() => setIsAddModalOpen(true)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "10px 20px",
                  borderRadius: "10px",
                  backgroundColor: "var(--primary-container)",
                  color: "var(--on-primary-container)",
                  fontSize: "14px",
                  fontWeight: 600,
                  border: "none",
                  cursor: "pointer",
                }}
              >
                <Plus size={16} />
                <span>+ Add First Source</span>
              </button>
            )}
          </div>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left", fontSize: "13px" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid var(--border)", color: "var(--text-muted)", fontSize: "12px", fontWeight: 600 }}>
                  <th style={{ padding: "14px 16px", width: "40px" }}>
                    <button
                      onClick={handleToggleSelectAll}
                      style={{ background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", color: allFilteredSelected ? "#7C3AED" : "var(--text-muted)" }}
                    >
                      {allFilteredSelected ? <CheckSquare size={16} /> : <Square size={16} />}
                    </button>
                  </th>
                  <th style={{ padding: "14px 16px" }}>Source Name</th>
                  <th style={{ padding: "14px 16px" }}>Type</th>
                  <th style={{ padding: "14px 16px" }}>Status</th>
                  <th style={{ padding: "14px 16px" }}>Chunks</th>
                  <th style={{ padding: "14px 16px" }}>Size</th>
                  <th style={{ padding: "14px 16px" }}>Ingested</th>
                  <th style={{ padding: "14px 16px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredSources.map((item) => {
                  const typeCfg = TYPE_CONFIG[item.type] || TYPE_CONFIG.text;
                  const TypeIcon = typeCfg.icon;
                  const isSelected = selectedIds.has(item.id);

                  return (
                    <tr
                      key={item.id}
                      style={{
                        borderBottom: "1px solid var(--border)",
                        backgroundColor: isSelected ? "rgba(124, 58, 237, 0.04)" : "transparent",
                        transition: "background-color 0.15s ease",
                      }}
                      onMouseEnter={(e) => {
                        if (!isSelected) (e.currentTarget as HTMLElement).style.backgroundColor = "var(--surface-container-high)";
                      }}
                      onMouseLeave={(e) => {
                        if (!isSelected) (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
                      }}
                    >
                      <td style={{ padding: "12px 16px" }}>
                        <button
                          onClick={() => handleToggleOne(item.id)}
                          style={{ background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", color: isSelected ? "#7C3AED" : "var(--text-muted)" }}
                        >
                          {isSelected ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </td>

                      {/* Name - Clickable to open Document Viewer */}
                      <td style={{ padding: "12px 16px" }}>
                        <div
                          onClick={() => setPreviewItem(item)}
                          title="Click to open and read document"
                          style={{ display: "flex", alignItems: "center", gap: "10px", cursor: "pointer" }}
                        >
                          <div
                            style={{
                              width: "32px",
                              height: "32px",
                              borderRadius: "8px",
                              backgroundColor: `${typeCfg.color}18`,
                              color: typeCfg.color,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              flexShrink: 0,
                            }}
                          >
                            <TypeIcon size={16} />
                          </div>
                          <div>
                            <div style={{ fontWeight: 600, color: "var(--text)" }}>{item.name}</div>
                            {item.storage_path && (
                              <div style={{ fontSize: "11px", color: "var(--text-muted)", maxWidth: "340px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {item.storage_path}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Type */}
                      <td style={{ padding: "12px 16px" }}>
                        <span
                          style={{
                            fontSize: "11px",
                            fontWeight: 600,
                            color: typeCfg.color,
                            backgroundColor: `${typeCfg.color}15`,
                            border: `1px solid ${typeCfg.color}30`,
                            padding: "2px 8px",
                            borderRadius: "6px",
                            textTransform: "uppercase",
                          }}
                        >
                          {typeCfg.label}
                        </span>
                      </td>

                      {/* Status */}
                      <td style={{ padding: "12px 16px" }}>
                        {item.status === "ready" ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#10B981", fontSize: "12px", fontWeight: 500 }}>
                            <CheckCircle2 size={14} />
                            <span>Ready</span>
                          </span>
                        ) : item.status === "processing" || item.status === "pending" || item.status === "uploading" ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#F59E0B", fontSize: "12px", fontWeight: 500 }}>
                            {/* Change the style here to use custom-spin */}
                            <Loader2 size={14} style={{ animation: "custom-spin 1s linear infinite" }} />
                            <span className="capitalize">{item.status === "pending" ? "Uploading..." : "Processing..."}</span>
                          </span>
                        ) : (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#EF4444", fontSize: "12px", fontWeight: 500 }}>
                            <AlertCircle size={14} />
                            <span>Failed</span>
                          </span>
                        )}
                      </td>

                      {/* Chunks */}
                      <td style={{ padding: "12px 16px", color: "var(--text-muted)", fontSize: "12px" }}>
                        {item.chunk_count > 0 ? (
                          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 500, color: "var(--text)" }}>
                            {item.chunk_count}
                          </span>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>—</span>
                        )}
                      </td>

                      {/* Size */}
                      <td style={{ padding: "12px 16px", color: "var(--text-muted)", fontSize: "12px" }}>
                        {formatBytes(item.file_size_bytes)}
                      </td>

                      {/* Created */}
                      <td style={{ padding: "12px 16px", color: "var(--text-muted)", fontSize: "12px" }}>
                        {item.created_at ? new Date(item.created_at).toLocaleDateString() : "Recently"}
                      </td>

                      {/* Actions */}
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: "6px" }}>
                          {/* Open document button */}
                          <button
                            onClick={() => setPreviewItem(item)}
                            title="Open Document & Read Content"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              padding: "6px 10px",
                              borderRadius: "6px",
                              border: "1px solid var(--border)",
                              backgroundColor: "var(--surface)",
                              color: "var(--text)",
                              cursor: "pointer",
                              fontSize: "12px",
                              fontWeight: 500,
                            }}
                          >
                            <Eye size={13} />
                            <span>Open</span>
                          </button>

                          <button
                            onClick={() => handleDeleteOne(item.id)}
                            title="Delete"
                            style={{
                              padding: "6px",
                              borderRadius: "6px",
                              border: "1px solid var(--border)",
                              backgroundColor: "var(--surface)",
                              color: "#EF4444",
                              cursor: "pointer",
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Figma-aligned Add Source Modal ── */}
      <AddSourceModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        projectId={projectId}
        projectName={project?.name}
        onSourceAdded={() => {
          loadData(true);
        }}
      />

      {/* ── Open / Preview Document & Text Content Modal ── */}
      <SourcePreviewModal
        isOpen={previewItem !== null}
        onClose={() => setPreviewItem(null)}
        source={previewItem}
        projectId={projectId}
        projectName={project?.name}
        onReprocess={async (sourceId) => {
          await sourcesAPI.reprocess(projectId, sourceId);
          loadData();
        }}
        onDelete={async (sourceId) => {
          await sourcesAPI.delete(projectId, sourceId);
          loadData();
        }}
      />
    </div>
  );
}
