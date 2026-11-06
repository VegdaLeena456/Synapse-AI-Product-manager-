"use client";

/**
 * Knowledge Base Page
 * Unified real repository view across all projects with:
 * - Real data fetched from FastAPI backend & PostgreSQL
 * - Live stats (Total sources, Ready, Total Chunks, Storage)
 * - Search & Filter (by type, status, project)
 * - Bulk and row actions (Delete via sourcesAPI, Reprocess via sourcesAPI)
 * - Live source preview modal
 * - Elegant empty state with link to projects
 */

import { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  FileText, Globe, Video, StickyNote, Search, Filter,
  Trash2, RefreshCw, Plus, CheckSquare, Square,
  Download, Eye, AlertCircle, CheckCircle2, Clock,
  Layers, Database, ExternalLink, X, Loader2, ArrowRight,
  Image as ImageIcon,
  Loader
} from "lucide-react";
import { FigmaIcon } from "@/components/icons/figma-icon";
import { projectsAPI, sourcesAPI } from "@/lib/api";
import { AddSourceModal } from "@/components/research/add-source-modal";
import { SourcePreviewModal } from "@/components/research/source-preview-modal";

interface KnowledgeItem {
  id: string;
  name: string;
  type: string;
  projectName: string;
  projectId: string;
  status: "ready" | "processing" | "failed";
  chunkCount: number;
  chunk_count?: number;
  fileSizeBytes: number;
  file_size_bytes?: number;
  storage_path?: string;
  metadata?: any;
  createdAt: string;
  previewExcerpt: string;
  authorOrDomain?: string;
}

const TYPE_CONFIG: Record<string, { icon: React.ElementType; color: string; label: string }> = {
  pdf: { icon: FileText, color: "#EF4444", label: "PDF" },
  docx: { icon: FileText, color: "#3B82F6", label: "DOCX" },
  url: { icon: Globe, color: "#0D9488", label: "Website" },
  youtube: { icon: Video, color: "#DC2626", label: "YouTube" },
  text: { icon: StickyNote, color: "#D97706", label: "Note" },
  document: { icon: FileText, color: "#A855F7", label: "Doc" },
  image: { icon: ImageIcon, color: "#0EA5E9", label: "Image" },
  figma: { icon: FigmaIcon, color: "#A259FF", label: "Figma" },
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

export default function KnowledgeBasePage() {
  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewItem, setPreviewItem] = useState<KnowledgeItem | null>(null);
  const [isProcessingBulk, setIsProcessingBulk] = useState(false);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);

  // Load real data from backend
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const projectList = await projectsAPI.list();
      const allItems: KnowledgeItem[] = [];

      for (const p of projectList) {
        try {
          const sources = await sourcesAPI.list(p.id);
          for (const s of (sources || [])) {
            allItems.push({
              id: s.id,
              name: s.name,
              type: s.type,
              projectName: p.name,
              projectId: p.id,
              status: s.status,
              chunkCount: s.chunk_count || 0,
              chunk_count: s.chunk_count || 0,
              fileSizeBytes: s.file_size_bytes || 0,
              file_size_bytes: s.file_size_bytes || 0,
              storage_path: s.storage_path,
              metadata: s.metadata_ || s.metadata,
              createdAt: s.created_at ? new Date(s.created_at).toLocaleDateString() : "Recently",
              previewExcerpt: s.error_message || (s.status === "ready" ? "Indexed and embedded in PostgreSQL vector store." : "Processing ingestion pipeline..."),
              authorOrDomain: s.source_url || (s.type === "pdf" ? "PDF Document" : s.type === "docx" ? "Word Document" : s.type === "figma" ? "Figma Design" : "Direct Text"),
            });
          }
        } catch (err) {
          console.error(`Failed to load sources for project ${p.id}:`, err);
        }
      }

      setItems(allItems);
    } catch (err) {
      console.error("Failed to load knowledge base:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Available unique projects
  const projects = useMemo(() => {
    const map = new Map<string, string>();
    items.forEach(i => map.set(i.projectId, i.projectName));
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [items]);

  // Filtered items
  const filteredItems = useMemo(() => {
    return items.filter(item => {
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchesName = item.name.toLowerCase().includes(query);
        const matchesProject = item.projectName.toLowerCase().includes(query);
        const matchesExcerpt = item.previewExcerpt.toLowerCase().includes(query);
        if (!matchesName && !matchesProject && !matchesExcerpt) return false;
      }
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (projectFilter !== "all" && item.projectId !== projectFilter) return false;
      return true;
    });
  }, [items, searchQuery, typeFilter, statusFilter, projectFilter]);

  // Stats
  const stats = useMemo(() => {
    const total = items.length;
    const ready = items.filter(i => i.status === "ready").length;
    const processing = items.filter(i => i.status === "processing").length;
    const totalChunks = items.reduce((acc, i) => acc + i.chunkCount, 0);
    const totalBytes = items.reduce((acc, i) => acc + i.fileSizeBytes, 0);
    return { total, ready, processing, totalChunks, totalBytes };
  }, [items]);

  // Selection handlers
  const allFilteredSelected = filteredItems.length > 0 && filteredItems.every(i => selectedIds.has(i.id));

  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map(i => i.id)));
    }
  };

  const handleToggleOne = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Row delete
  const handleDeleteOne = async (projectId: string, sourceId: string) => {
    try {
      await sourcesAPI.delete(projectId, sourceId);
      setItems(prev => prev.filter(i => i.id !== sourceId));
      setSelectedIds(prev => {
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
    const toDelete = items.filter(i => selectedIds.has(i.id));
    for (const item of toDelete) {
      try {
        await sourcesAPI.delete(item.projectId, item.id);
      } catch (err) {
        console.error("Failed to delete source:", item.id, err);
      }
    }
    setItems(prev => prev.filter(i => !selectedIds.has(i.id)));
    setSelectedIds(new Set());
  };

  const handleReprocessSelected = async () => {
    setIsProcessingBulk(true);
    const toReprocess = items.filter(i => selectedIds.has(i.id));
    for (const item of toReprocess) {
      try {
        await sourcesAPI.reprocess(item.projectId, item.id);
      } catch (err) {
        console.error("Failed to reprocess source:", item.id, err);
      }
    }
    setIsProcessingBulk(false);
    loadData();
  };

  return (
    <div style={{ padding: "32px", maxWidth: "1400px", margin: "0 auto" }}>
      {/* ── Page Header ─────────────────────────────────────────────────── */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "28px" }}>
        <div>
          <h1 style={{ fontSize: "28px", fontWeight: 800, color: "var(--text)", margin: "0 0 6px", letterSpacing: "-0.5px" }}>
            Knowledge Base
          </h1>
          <p style={{ fontSize: "14px", color: "var(--text-muted)", margin: 0 }}>
            Unified view of all ingested documents, embeddings, and chunks across projects.
          </p>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <button
            id="knowledge-add-source-btn"
            onClick={() => setIsAddModalOpen(true)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "9px 18px",
              borderRadius: "10px",
              border: "none",
              backgroundColor: "var(--primary-container)",
              color: "var(--on-primary-container)",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
              boxShadow: "0 0 20px rgba(124, 92, 252, 0.35)",
              transition: "all 0.15s ease",
            }}
          >
            <Plus size={16} />
            <span>Add Source</span>
          </button>

          <button
            onClick={loadData}
            disabled={loading}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "8px",
              padding: "9px 16px",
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

      {/* ── Stats Row ───────────────────────────────────────────────────── */}
      <div style={{
        display: "grid",
        gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
        gap: "16px",
        marginBottom: "28px",
      }}>
        <div style={{
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          padding: "20px",
          display: "flex",
          alignItems: "center",
          gap: "16px",
        }}>
          <div style={{
            width: "44px", height: "44px", borderRadius: "10px",
            background: "rgba(124, 58, 237, 0.12)", color: "#7C3AED",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <Database size={22} />
          </div>
          <div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>Total Sources</div>
            <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--text)" }}>{stats.total}</div>
          </div>
        </div>

        <div style={{
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          padding: "20px",
          display: "flex",
          alignItems: "center",
          gap: "16px",
        }}>
          <div style={{
            width: "44px", height: "44px", borderRadius: "10px",
            background: "rgba(16, 185, 129, 0.12)", color: "#10B981",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <CheckCircle2 size={22} />
          </div>
          <div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>Ready / Indexed</div>
            <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--text)" }}>{stats.ready}</div>
          </div>
        </div>

        <div style={{
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          padding: "20px",
          display: "flex",
          alignItems: "center",
          gap: "16px",
        }}>
          <div style={{
            width: "44px", height: "44px", borderRadius: "10px",
            background: "rgba(245, 158, 11, 0.12)", color: "#F59E0B",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <Layers size={22} />
          </div>
          <div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>Total Chunks</div>
            <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--text)" }}>{stats.totalChunks}</div>
          </div>
        </div>

        <div style={{
          backgroundColor: "var(--surface)",
          border: "1px solid var(--border)",
          borderRadius: "14px",
          padding: "20px",
          display: "flex",
          alignItems: "center",
          gap: "16px",
        }}>
          <div style={{
            width: "44px", height: "44px", borderRadius: "10px",
            background: "rgba(8, 145, 178, 0.12)", color: "#0891B2",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <Clock size={22} />
          </div>
          <div>
            <div style={{ fontSize: "12px", color: "var(--text-muted)", fontWeight: 500 }}>Total Ingested Data</div>
            <div style={{ fontSize: "24px", fontWeight: 700, color: "var(--text)" }}>{formatBytes(stats.totalBytes)}</div>
          </div>
        </div>
      </div>

      {/* ── Search, Filters & Bulk Actions Toolbar ──────────────────────── */}
      <div style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "16px",
        marginBottom: "20px",
      }}>
        {/* Search & Select Filters */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", flexWrap: "wrap", flex: 1 }}>
          {/* Search Bar */}
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            padding: "8px 14px",
            borderRadius: "10px",
            backgroundColor: "var(--surface)",
            border: "1px solid var(--border)",
            minWidth: "260px",
          }}>
            <Search size={16} color="var(--text-muted)" />
            <input
              type="text"
              placeholder="Search sources or excerpts..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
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

          {/* Type Filter */}
          <select
            value={typeFilter}
            onChange={e => setTypeFilter(e.target.value)}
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
            <option value="image">Images</option>
            <option value="url">Websites</option>
            <option value="youtube">YouTube Videos</option>
            <option value="text">Notes & Texts</option>
          </select>

          {/* Status Filter */}
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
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

          {/* Project Filter */}
          {projects.length > 0 && (
            <select
              value={projectFilter}
              onChange={e => setProjectFilter(e.target.value)}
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
              <option value="all">All Projects</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          )}
        </div>

        {/* Bulk Action Controls */}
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
      <div style={{
        backgroundColor: "var(--surface)",
        borderRadius: "14px",
        border: "1px solid var(--border)",
        overflow: "hidden",
      }}>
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
        ) : filteredItems.length === 0 ? (
          <div style={{ padding: "64px 20px", textAlign: "center" }}>
            <div style={{
              width: "56px", height: "56px", borderRadius: "50%",
              backgroundColor: "var(--surface-container-high)", color: "var(--text-muted)",
              display: "flex", alignItems: "center", justifyContent: "center",
              margin: "0 auto 16px",
            }}>
              <Database size={28} />
            </div>
            <h3 style={{ fontSize: "18px", fontWeight: 700, color: "var(--text)", margin: "0 0 8px" }}>
              {items.length === 0 ? "No sources in your knowledge base yet" : "No matching sources found"}
            </h3>
            <p style={{ fontSize: "14px", color: "var(--text-muted)", margin: "0 auto 24px", maxWidth: "420px", lineHeight: 1.5 }}>
              {items.length === 0
                ? "Your PostgreSQL database is connected and ready. Choose a project from your workspace to upload PDFs, DOCX, scrape URLs, or paste notes."
                : "No knowledge sources match your current search and filter settings. Try clearing your filters."}
            </p>
            {items.length === 0 && (
              <Link
                href="/projects"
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
                  textDecoration: "none",
                }}
              >
                <span>Go to Projects</span>
                <ArrowRight size={16} />
              </Link>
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
                  <th style={{ padding: "14px 16px" }}>Project</th>
                  <th style={{ padding: "14px 16px" }}>Type</th>
                  <th style={{ padding: "14px 16px" }}>Status</th>
                  <th style={{ padding: "14px 16px" }}>Chunks</th>
                  <th style={{ padding: "14px 16px" }}>Size</th>
                  <th style={{ padding: "14px 16px" }}>Ingested</th>
                  <th style={{ padding: "14px 16px", textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map(item => {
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
                      onMouseEnter={e => {
                        if (!isSelected) (e.currentTarget as HTMLElement).style.backgroundColor = "var(--surface-container-high)";
                      }}
                      onMouseLeave={e => {
                        if (!isSelected) (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
                      }}
                    >
                      {/* Checkbox */}
                      <td style={{ padding: "12px 16px" }}>
                        <button
                          onClick={() => handleToggleOne(item.id)}
                          style={{ background: "none", border: "none", cursor: "pointer", display: "flex", alignItems: "center", color: isSelected ? "#7C3AED" : "var(--text-muted)" }}
                        >
                          {isSelected ? <CheckSquare size={16} /> : <Square size={16} />}
                        </button>
                      </td>

                      {/* Name */}
                      <td style={{ padding: "12px 16px", fontWeight: 600, color: "var(--text)" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                          <div style={{
                            width: "30px", height: "30px", borderRadius: "8px",
                            backgroundColor: `${typeCfg.color}15`,
                            color: typeCfg.color,
                            display: "flex", alignItems: "center", justifyContent: "center",
                            flexShrink: 0,
                          }}>
                            <TypeIcon size={16} />
                          </div>
                          <div>
                            <div style={{ maxWidth: "280px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                              {item.name}
                            </div>
                            {item.authorOrDomain && (
                              <div style={{ fontSize: "11px", color: "var(--text-muted)", fontWeight: 400 }}>
                                {item.authorOrDomain}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Project */}
                      <td style={{ padding: "12px 16px", color: "var(--text-muted)" }}>
                        <Link
                          href={`/projects/${item.projectId}`}
                          style={{
                            padding: "3px 8px", borderRadius: "6px",
                            backgroundColor: "var(--surface-container-high)", fontSize: "12px",
                            border: "1px solid var(--border)",
                            color: "var(--text)",
                            textDecoration: "none",
                            display: "inline-flex",
                            alignItems: "center",
                            gap: "4px",
                          }}
                        >
                          <span>{item.projectName}</span>
                          <ExternalLink size={11} color="var(--text-muted)" />
                        </Link>
                      </td>

                      {/* Type */}
                      <td style={{ padding: "12px 16px" }}>
                        <span style={{
                          display: "inline-flex", alignItems: "center", gap: "5px",
                          padding: "2px 8px", borderRadius: "6px",
                          backgroundColor: `${typeCfg.color}15`,
                          color: typeCfg.color,
                          fontSize: "11px", fontWeight: 600,
                        }}>
                          {typeCfg.label}
                        </span>
                      </td>

                      {/* Status */}
                      <td style={{ padding: "12px 16px" }}>
                        {item.status === "ready" && (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#10B981", fontSize: "12px", fontWeight: 500 }}>
                            <CheckCircle2 size={12} />
                            Ready
                          </span>
                        )}
                        {item.status === "processing" && (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#F59E0B", fontSize: "12px", fontWeight: 500 }}>
                            <RefreshCw size={12} className="animate-spin" />
                            Processing
                          </span>
                        )}
                        {item.status === "failed" && (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: "5px", color: "#EF4444", fontSize: "12px", fontWeight: 500 }}>
                            <AlertCircle size={12} />
                            Failed
                          </span>
                        )}
                      </td>

                      {/* Chunks */}
                      <td style={{ padding: "12px 16px", color: "var(--text)" }}>
                        {item.chunkCount > 0 ? (
                          <span style={{ fontWeight: 600 }}>{item.chunkCount}</span>
                        ) : (
                          <span style={{ color: "var(--text-muted)" }}>—</span>
                        )}
                      </td>

                      {/* Size */}
                      <td style={{ padding: "12px 16px", color: "var(--text-muted)", fontSize: "12px" }}>
                        {formatBytes(item.fileSizeBytes)}
                      </td>

                      {/* Created */}
                      <td style={{ padding: "12px 16px", color: "var(--text-muted)", fontSize: "12px" }}>
                        {item.createdAt}
                      </td>

                      {/* Actions */}
                      <td style={{ padding: "12px 16px", textAlign: "right" }}>
                        <div style={{ display: "inline-flex", gap: "6px" }}>
                          <button
                            onClick={() => setPreviewItem(item)}
                            title="Preview Content"
                            style={{
                              padding: "6px", borderRadius: "6px",
                              border: "1px solid var(--border)", backgroundColor: "var(--surface)",
                              color: "var(--text-muted)", cursor: "pointer",
                            }}
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            onClick={() => handleDeleteOne(item.projectId, item.id)}
                            title="Delete"
                            style={{
                              padding: "6px", borderRadius: "6px",
                              border: "1px solid var(--border)", backgroundColor: "var(--surface)",
                              color: "#EF4444", cursor: "pointer",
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

      {/* ── Open / Preview Document & Text Content Modal ── */}
      <SourcePreviewModal
        isOpen={previewItem !== null}
        onClose={() => setPreviewItem(null)}
        source={previewItem}
        projectId={previewItem?.projectId}
        projectName={previewItem?.projectName}
        onReprocess={async (sourceId) => {
          if (previewItem) {
            await sourcesAPI.reprocess(previewItem.projectId, sourceId);
            loadData();
          }
        }}
        onDelete={async (sourceId) => {
          if (previewItem) {
            await sourcesAPI.delete(previewItem.projectId, sourceId);
            loadData();
          }
        }}
      />

      {/* ── Figma-aligned Add Source Modal ── */}
      <AddSourceModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        onSourceAdded={() => {
          loadData();
        }}
      />
    </div>
  );
}
