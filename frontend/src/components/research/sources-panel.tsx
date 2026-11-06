"use client";

/**
 * Sources Panel — left column of the Research Hub (280px).
 * Displays project sources, context selection checkboxes,
 * "+ Add Source" button opening the Figma-designed AddSourceModal,
 * and "Open Source" capability opening the SourcePreviewModal.
 */

import { useState } from "react";
import Link from "next/link";
import {
  FileText, Globe, Video, StickyNote, Upload,
  CheckSquare, Square, RefreshCw, Trash2, Plus,
  Loader2, AlertCircle, Eye, Database, ArrowRight,
  Image as ImageIcon
} from "lucide-react";
import { FigmaIcon } from "@/components/icons/figma-icon";
import { AddSourceModal } from "./add-source-modal";
import { SourcePreviewModal } from "./source-preview-modal";

export interface SourceItem {
  id: string;
  name: string;
  type: string;
  status: string;
  chunk_count: number;
  file_size_bytes?: number;
  storage_path?: string;
  error_message?: string;
  created_at?: string;
  metadata?: any;
}

interface SourcesPanelProps {
  sources: SourceItem[];
  selectedIds: Set<string>;
  projectId: string;
  projectName?: string;
  onToggleSource: (id: string) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onUploadFile?: (file: File) => void;
  onAddUrl?: (url: string) => void;
  onAddText?: (name: string, content: string) => void;
  onDeleteSource: (id: string) => void;
  onReprocess: (id: string) => void;
  onSourceAdded?: (newSource: any) => void;
  loading?: boolean;
}

const TYPE_ICONS: Record<string, React.ElementType> = {
  pdf: FileText,
  docx: FileText,
  url: Globe,
  youtube: Video,
  text: StickyNote,
  document: FileText,
  image: ImageIcon,
  figma: FigmaIcon,
};

const TYPE_COLORS: Record<string, string> = {
  pdf: "#EF4444",
  docx: "#3B82F6",
  url: "#10B981",
  youtube: "#DC2626",
  text: "#F59E0B",
  document: "#A855F7",
  image: "#0EA5E9",
  figma: "#A259FF",
};

const TYPE_LABELS: Record<string, string> = {
  pdf: "PDF",
  docx: "DOCX",
  url: "Website",
  youtube: "YouTube",
  text: "Note",
  document: "Doc",
  image: "Image (OCR)",
  figma: "Figma",
};

export function SourcesPanel({
  sources,
  selectedIds,
  projectId,
  projectName,
  onToggleSource,
  onSelectAll,
  onDeselectAll,
  onDeleteSource,
  onReprocess,
  onSourceAdded,
  loading,
}: SourcesPanelProps) {
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [previewingSource, setPreviewingSource] = useState<SourceItem | null>(null);

  const readySources = sources.filter((s) => s.status === "ready");
  const allSelected = readySources.length > 0 && readySources.every((s) => selectedIds.has(s.id));

  return (
    <>
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          height: "100%",
          borderRight: "1px solid rgba(255, 255, 255, 0.08)",
          backgroundColor: "rgba(15, 17, 21, 0.9)",
          backdropFilter: "blur(20px)",
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: "16px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexShrink: 0,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <h2 style={{ fontSize: "14px", fontWeight: 700, color: "#E4E4E7", margin: 0 }}>
                Sources
              </h2>
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  color: "#7C5CFC",
                  padding: "2px 8px",
                  borderRadius: "9999px",
                  backgroundColor: "rgba(124, 92, 252, 0.15)",
                }}
              >
                {selectedIds.size} / {readySources.length}
              </span>
            </div>
            <p style={{ fontSize: "11px", color: "#71717A", margin: "4px 0 0" }}>
              Selected for context
            </p>
          </div>

          {/* <button
            onClick={() => setIsAddModalOpen(true)}
            title="Add Source"
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              padding: "6px 10px",
              borderRadius: "8px",
              backgroundColor: "rgba(124, 92, 252, 0.15)",
              border: "1px solid rgba(124, 92, 252, 0.3)",
              color: "#A78BFA",
              cursor: "pointer",
              fontSize: "12px",
              fontWeight: 600,
              transition: "all 0.15s ease",
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(124, 92, 252, 0.25)";
              (e.currentTarget as HTMLElement).style.borderColor = "rgba(124, 92, 252, 0.5)";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(124, 92, 252, 0.15)";
              (e.currentTarget as HTMLElement).style.borderColor = "rgba(124, 92, 252, 0.3)";
            }}
          >
            <Plus size={14} />
            <span>Add</span>
          </button> */}
        </div>

        {/* Select all toggle */}
        {readySources.length > 0 && (
          <div
            style={{
              padding: "8px 16px",
              borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
              display: "flex",
              alignItems: "center",
              gap: "8px",
              flexShrink: 0,
            }}
          >
            <button
              onClick={allSelected ? onDeselectAll : onSelectAll}
              style={{
                display: "flex",
                alignItems: "center",
                gap: "6px",
                fontSize: "12px",
                color: allSelected ? "#7C5CFC" : "#71717A",
                background: "none",
                border: "none",
                cursor: "pointer",
                padding: 0,
                fontWeight: 500,
              }}
            >
              {allSelected ? <CheckSquare size={14} color="#7C5CFC" /> : <Square size={14} color="#71717A" />}
              {allSelected ? "Deselect all" : "Select all"}
            </button>
          </div>
        )}

        {/* Source list */}
        <div style={{ flex: 1, overflowY: "auto", padding: "12px" }}>
          {loading && (
            <div style={{ display: "flex", justifyContent: "center", padding: "24px" }}>
              <Loader2 size={20} style={{ animation: "spin 1s linear infinite", color: "#7C5CFC" }} />
            </div>
          )}

          {!loading && sources.length === 0 && (
            <div
              style={{
                padding: "32px 16px",
                textAlign: "center",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "12px",
              }}
            >
              <div
                style={{
                  width: "48px",
                  height: "48px",
                  borderRadius: "12px",
                  backgroundColor: "rgba(255, 255, 255, 0.03)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  border: "1px dashed rgba(255, 255, 255, 0.1)",
                }}
              >
                <Upload size={20} color="#71717A" />
              </div>
              <p style={{ fontSize: "13px", color: "#71717A", margin: 0, fontWeight: 500 }}>
                No sources yet
              </p>
              <p style={{ fontSize: "11px", color: "#52525B", margin: 0, maxWidth: "200px", lineHeight: 1.4 }}>
                Click &ldquo;+ Add Source&rdquo; to add PDFs, web pages, YouTube transcripts, or notes.
              </p>
              <button
                onClick={() => setIsAddModalOpen(true)}
                style={{
                  padding: "8px 16px",
                  borderRadius: "8px",
                  backgroundColor: "rgba(124, 92, 252, 0.15)",
                  border: "1px solid rgba(124, 92, 252, 0.3)",
                  color: "#A78BFA",
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                }}
              >
                <Plus size={14} />
                <span>Add Source</span>
              </button>
            </div>
          )}

          {sources.map((source) => {
            const Icon = TYPE_ICONS[source.type] || FileText;
            const color = TYPE_COLORS[source.type] || "#7C5CFC";
            const label = TYPE_LABELS[source.type] || "File";
            const isReady = source.status === "ready";
            const isSelected = selectedIds.has(source.id);

            return (
              <div
                key={source.id}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                  padding: "12px",
                  borderRadius: "12px",
                  transition: "all 0.15s ease",
                  backgroundColor: isSelected ? "rgba(124, 92, 252, 0.08)" : "rgba(255, 255, 255, 0.02)",
                  border: isSelected ? "1px solid rgba(124, 92, 252, 0.3)" : "1px solid rgba(255, 255, 255, 0.05)",
                  marginBottom: "8px",
                }}
              >
                {/* Top row: Checkbox + Icon + Title + Type Badge */}
                <div style={{ display: "flex", alignItems: "flex-start", gap: "10px" }}>
                  {/* Context Checkbox */}
                  <button
                    onClick={() => isReady && onToggleSource(source.id)}
                    disabled={!isReady}
                    title={isReady ? (isSelected ? "Deselect for context" : "Select for context") : "Source not ready"}
                    style={{
                      background: "none",
                      border: "none",
                      padding: 0,
                      cursor: isReady ? "pointer" : "default",
                      flexShrink: 0,
                      marginTop: "2px",
                      display: "flex",
                    }}
                  >
                    {isReady ? (
                      isSelected ? (
                        <CheckSquare size={16} color="#7C5CFC" />
                      ) : (
                        <Square size={16} color="#71717A" />
                      )
                    ) : source.status === "processing" ? (
                      <Loader2 size={16} style={{ animation: "spin 1s linear infinite", color: "#FBBF24" }} />
                    ) : source.status === "failed" ? (
                      <AlertCircle size={16} color="#F87171" />
                    ) : (
                      <Loader2 size={16} style={{ color: "#52525B" }} />
                    )}
                  </button>

                  {/* Icon + info - Clicking opens the Source Preview */}
                  <div
                    onClick={() => setPreviewingSource(source)}
                    title="Click to open and inspect source"
                    style={{ flex: 1, minWidth: 0, cursor: "pointer" }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <div
                        style={{
                          width: "26px",
                          height: "26px",
                          borderRadius: "7px",
                          backgroundColor: `${color}1A`,
                          color: color,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          flexShrink: 0,
                        }}
                      >
                        <Icon size={13} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <span
                          style={{
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#E4E4E7",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            display: "block",
                          }}
                        >
                          {source.name}
                        </span>
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 600,
                            color: color,
                            padding: "1px 5px",
                            borderRadius: "4px",
                            backgroundColor: `${color}18`,
                          }}
                        >
                          {label}
                        </span>
                      </div>
                    </div>

                    <div style={{ fontSize: "11px", color: "#71717A", marginTop: "4px" }}>
                      {source.status === "ready" && `${source.chunk_count} chunks • Ready`}
                      {source.status === "processing" && "Processing vector embeddings..."}
                      {source.status === "failed" && (
                        <span style={{ color: "#F87171" }}>
                          Failed{source.error_message ? `: ${source.error_message.slice(0, 36)}...` : ""}
                        </span>
                      )}
                      {source.status === "pending" && "Queued..."}
                    </div>
                  </div>
                </div>

                {/* Actions row: Open / Preview + Retry + Delete */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    paddingTop: "6px",
                    borderTop: "1px solid rgba(255, 255, 255, 0.05)",
                  }}
                >
                  {/* Open Source Button */}
                  <button
                    onClick={() => setPreviewingSource(source)}
                    title="Open source details"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "4px",
                      padding: "4px 8px",
                      borderRadius: "6px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.08)",
                      color: "#A1A1AA",
                      fontSize: "11px",
                      fontWeight: 500,
                      cursor: "pointer",
                    }}
                    onMouseEnter={(e) => {
                      (e.currentTarget as HTMLElement).style.color = "#FFFFFF";
                      (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255, 255, 255, 0.08)";
                    }}
                    onMouseLeave={(e) => {
                      (e.currentTarget as HTMLElement).style.color = "#A1A1AA";
                      (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255, 255, 255, 0.04)";
                    }}
                  >
                    <Eye size={12} />
                    <span>Open</span>
                  </button>

                  <div style={{ display: "flex", gap: "6px" }}>
                    {source.status === "failed" && (
                      <button
                        onClick={() => onReprocess(source.id)}
                        title="Retry indexing"
                        style={{
                          padding: "4px 8px",
                          borderRadius: "6px",
                          border: "1px solid rgba(251, 191, 36, 0.3)",
                          backgroundColor: "rgba(251, 191, 36, 0.1)",
                          color: "#FBBF24",
                          cursor: "pointer",
                          fontSize: "11px",
                          fontWeight: 500,
                          display: "flex",
                          alignItems: "center",
                          gap: "4px",
                        }}
                      >
                        <RefreshCw size={11} />
                        <span>Retry</span>
                      </button>
                    )}

                    <button
                      onClick={() => onDeleteSource(source.id)}
                      title="Delete source"
                      style={{
                        padding: "4px 8px",
                        borderRadius: "6px",
                        border: "1px solid rgba(239, 68, 68, 0.3)",
                        backgroundColor: "rgba(239, 68, 68, 0.1)",
                        color: "#F87171",
                        cursor: "pointer",
                        fontSize: "11px",
                        fontWeight: 500,
                        display: "flex",
                        alignItems: "center",
                        gap: "4px",
                      }}
                    >
                      <Trash2 size={11} />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer Actions: + Add Source button & Manage Knowledge Base */}
        <div
          style={{
            padding: "14px 16px",
            borderTop: "1px solid rgba(255, 255, 255, 0.08)",
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            flexShrink: 0,
          }}
        >
          {/* Main + Add Source Button */}
          <button
            id="sources-panel-add-btn"
            onClick={() => setIsAddModalOpen(true)}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              padding: "11px",
              borderRadius: "10px",
              border: "1.5px dashed rgba(124, 92, 252, 0.45)",
              backgroundColor: "rgba(124, 92, 252, 0.06)",
              color: "#A78BFA",
              cursor: "pointer",
              fontSize: "13px",
              fontWeight: 600,
              transition: "all 0.2s ease",
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(124, 92, 252, 0.14)";
              (e.currentTarget as HTMLElement).style.borderColor = "#7C5CFC";
              (e.currentTarget as HTMLElement).style.color = "#FFFFFF";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(124, 92, 252, 0.06)";
              (e.currentTarget as HTMLElement).style.borderColor = "rgba(124, 92, 252, 0.45)";
              (e.currentTarget as HTMLElement).style.color = "#A78BFA";
            }}
          >
            <Plus size={16} />
            <span>Add Source</span>
          </button>

          {/* Manage Knowledge Base Link */}
          <Link
            href={`/projects/${projectId}/knowledge`}
            style={{
              width: "100%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
              padding: "9px",
              borderRadius: "10px",
              border: "1px solid rgba(255, 255, 255, 0.08)",
              backgroundColor: "rgba(255, 255, 255, 0.02)",
              color: "#A1A1AA",
              fontSize: "12px",
              fontWeight: 500,
              textDecoration: "none",
              transition: "all 0.15s ease",
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255, 255, 255, 0.05)";
              (e.currentTarget as HTMLElement).style.color = "#FFFFFF";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255, 255, 255, 0.02)";
              (e.currentTarget as HTMLElement).style.color = "#A1A1AA";
            }}
          >
            <Database size={13} />
            <span>Manage Knowledge Base</span>
            <ArrowRight size={12} />
          </Link>
        </div>
      </div>

      {/* ── Figma-aligned Add Source Modal ── */}
      <AddSourceModal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        projectId={projectId}
        projectName={projectName}
        onSourceAdded={(newSource) => {
          if (onSourceAdded) onSourceAdded(newSource);
        }}
      />

      {/* ── Open / Preview Source Modal ── */}
      <SourcePreviewModal
        isOpen={previewingSource !== null}
        onClose={() => setPreviewingSource(null)}
        source={previewingSource}
        projectId={projectId}
        projectName={projectName}
        onReprocess={onReprocess}
        onDelete={onDeleteSource}
      />
    </>
  );
}