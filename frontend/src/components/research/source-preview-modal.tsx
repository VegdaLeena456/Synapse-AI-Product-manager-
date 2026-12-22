"use client";

import { useState, useEffect, useRef } from "react";
import {
  FileText, Globe, Video, StickyNote, X, RefreshCw,
  Trash2, ExternalLink, HardDrive, Layers, Clock,
  CheckCircle2, AlertCircle, Loader2, Image as ImageIcon,
  Download, Copy, Check, BookOpen, AlignLeft, Eye,
  Maximize2, ZoomIn, ZoomOut, Play
} from "lucide-react";
import { FigmaIcon } from "@/components/icons/figma-icon";
import { sourcesAPI } from "@/lib/api";
import { useAuthenticatedStorageUrl } from "@/lib/use-authenticated-storage";

export interface SourcePreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  source: {
    id: string;
    name: string;
    type: string;
    status: string;
    project_id?: string;
    chunk_count?: number;
    file_size_bytes?: number;
    storage_path?: string;
    error_message?: string;
    created_at?: string;
    metadata?: any;
  } | null;
  projectId?: string;
  projectName?: string;
  onReprocess?: (id: string) => void;
  onDelete?: (id: string) => void;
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

function formatBytes(bytes?: number): string {
  if (!bytes || bytes === 0) return "—";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
}

function extractYouTubeId(url?: string): string | null {
  if (!url) return null;
  const match = url.match(/(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=))([\w-]{11})/);
  return match ? match[1] : null;
}

function isImageFormat(type: string, filename?: string): boolean {
  if (type === "image") return true;
  if (!filename) return false;
  const lower = filename.toLowerCase();
  return [".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".bmp"].some((ext) => lower.endsWith(ext));
}

function isPdfFormat(type: string, filename?: string): boolean {
  if (type === "pdf") return true;
  if (!filename) return false;
  return filename.toLowerCase().endsWith(".pdf");
}

export function SourcePreviewModal({
  isOpen,
  onClose,
  source,
  projectId,
  projectName,
  onReprocess,
  onDelete,
}: SourcePreviewModalProps) {
  const [activeTab, setActiveTab] = useState<"document" | "text" | "chunks" | "details">("document");
  const [contentData, setContentData] = useState<{
    text_content: string;
    chunks: Array<{ id: string; chunk_index: number; page_number?: number; content: string; metadata?: Record<string, any> }>;
  } | null>(null);
  const [loadingContent, setLoadingContent] = useState(false);

  // Raw file blob state for PDF and Image rendering
  const [fileBlobUrl, setFileBlobUrl] = useState<string | null>(null);
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileLoadError, setFileLoadError] = useState<string | null>(null);

  const [isDeleting, setIsDeleting] = useState(false);
  const [isReprocessing, setIsReprocessing] = useState(false);
  const [downloadingFile, setDownloadingFile] = useState(false);
  const [copied, setCopied] = useState(false);
  const [zoomLevel, setZoomLevel] = useState<number>(100);

  const effectiveProjectId = projectId || source?.project_id;
  const isImage = source ? isImageFormat(source.type, source.storage_path || source.name) : false;
  const isPdf = source ? isPdfFormat(source.type, source.storage_path || source.name) : false;
  const isYoutube = source ? source.type === "youtube" : false;
  const isUrl = source ? source.type === "url" : false;
  const isText = source ? source.type === "text" : false;
  const isFigma = source ? source.type === "figma" : false;
  const isLocalFile = Boolean(
    source?.storage_path
    && !source.storage_path.startsWith("http")
    && source.type !== "figma"
  );

  const youtubeVideoId = isYoutube
    ? extractYouTubeId(source?.metadata?.url || source?.storage_path)
    : null;

  // Clean up object URL when closing or changing source
  useEffect(() => {
    return () => {
      if (fileBlobUrl) {
        URL.revokeObjectURL(fileBlobUrl);
      }
    };
  }, [fileBlobUrl]);

  // Reset tab on open
  useEffect(() => {
    if (isOpen) {
      setActiveTab("document");
      setZoomLevel(100);
      setFileLoadError(null);
    }
  }, [isOpen, source?.id]);

  // Fetch parsed text content and chunks
  useEffect(() => {
    if (isOpen && source && effectiveProjectId) {
      setLoadingContent(true);
      sourcesAPI.getContent(effectiveProjectId, source.id)
        .then((data) => {
          setContentData(data);
        })
        .catch((err) => {
          console.error("Failed to load source content:", err);
          setContentData(null);
        })
        .finally(() => setLoadingContent(false));
    } else {
      setContentData(null);
    }
  }, [isOpen, source, effectiveProjectId]);

  // Fetch raw file blob for images and PDFs
  useEffect(() => {
    if (isOpen && source && effectiveProjectId && isLocalFile && (isImage || isPdf)) {
      setLoadingFile(true);
      setFileLoadError(null);

      sourcesAPI.downloadBlob(effectiveProjectId, source.id)
        .then((blob) => {
          const url = URL.createObjectURL(blob);
          setFileBlobUrl(url);
        })
        .catch((err) => {
          console.error("Failed to download file blob for preview:", err);
          setFileLoadError("Could not load the original document preview.");
          setFileBlobUrl(null);
        })
        .finally(() => setLoadingFile(false));
    } else {
      setFileBlobUrl(null);
      setLoadingFile(false);
    }
  }, [isOpen, source, effectiveProjectId, isLocalFile, isImage, isPdf]);

  const rawSnapshotUrl = isFigma
    ? (contentData?.chunks?.[0]?.metadata?.snapshot_url || source?.metadata?.snapshot_url || null)
    : null;
  const {
    url: snapshotUrl,
    loading: loadingSnapshot,
    error: snapshotError,
  } = useAuthenticatedStorageUrl(rawSnapshotUrl);

  if (!isOpen || !source) return null;

  const Icon = TYPE_ICONS[source.type] || FileText;
  const color = TYPE_COLORS[source.type] || "#7C5CFC";

  const handleCopyText = () => {
    if (contentData?.text_content) {
      navigator.clipboard.writeText(contentData.text_content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleReprocess = async () => {
    if (!onReprocess) return;
    setIsReprocessing(true);
    try {
      await onReprocess(source.id);
    } finally {
      setIsReprocessing(false);
      onClose();
    }
  };

  const handleDelete = async () => {
    if (!onDelete) return;
    if (!confirm(`Are you sure you want to delete "${source.name}"?`)) return;
    setIsDeleting(true);
    try {
      await onDelete(source.id);
    } finally {
      setIsDeleting(false);
      onClose();
    }
  };

  const handleDownloadFile = async () => {
    if (!effectiveProjectId || !isLocalFile || downloadingFile) return;
    setDownloadingFile(true);
    try {
      const blob = await sourcesAPI.downloadBlob(effectiveProjectId, source.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = source.metadata?.original_filename || source.name || "download";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      console.error("Failed to download source file:", err);
    } finally {
      setDownloadingFile(false);
    }
  };

  const targetUrl = source.storage_path?.startsWith("http")
    ? source.storage_path
    : source.metadata?.url;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        backgroundColor: "rgba(0, 0, 0, 0.8)",
        backdropFilter: "blur(14px)",
        WebkitBackdropFilter: "blur(14px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "20px",
        animation: "fadeIn 0.2s ease-out",
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: "960px",
          height: "90vh",
          maxHeight: "820px",
          backgroundColor: "#14161C",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          borderRadius: "16px",
          boxShadow: "0 24px 72px -12px rgba(0, 0, 0, 0.9), 0 0 36px rgba(124, 92, 252, 0.15)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          animation: "scaleIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Top Header ── */}
        <div
          style={{
            padding: "16px 24px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "16px",
            flexShrink: 0,
            backgroundColor: "rgba(20, 22, 28, 0.95)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px", minWidth: 0 }}>
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "10px",
                backgroundColor: `${color}1A`,
                border: `1px solid ${color}40`,
                color: color,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
              }}
            >
              <Icon size={20} />
            </div>

            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                <h3
                  style={{
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontSize: "17px",
                    fontWeight: 700,
                    color: "#FFFFFF",
                    margin: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    maxWidth: "480px",
                  }}
                  title={source.name}
                >
                  {source.name}
                </h3>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 600,
                    color: color,
                    backgroundColor: `${color}18`,
                    border: `1px solid ${color}35`,
                    padding: "2px 8px",
                    borderRadius: "6px",
                    textTransform: "uppercase",
                  }}
                >
                  {source.type}
                </span>
                {source.status === "ready" ? (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      fontSize: "11px",
                      color: "#10B981",
                      backgroundColor: "rgba(16, 185, 129, 0.12)",
                      border: "1px solid rgba(16, 185, 129, 0.25)",
                      padding: "2px 8px",
                      borderRadius: "6px",
                    }}
                  >
                    <CheckCircle2 size={12} />
                    <span>Indexed</span>
                  </span>
                ) : source.status === "processing" ? (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "4px",
                      fontSize: "11px",
                      color: "#F59E0B",
                      backgroundColor: "rgba(245, 158, 11, 0.12)",
                      border: "1px solid rgba(245, 158, 11, 0.25)",
                      padding: "2px 8px",
                      borderRadius: "6px",
                    }}
                  >
                    <Loader2 size={12} className="animate-spin" />
                    <span>Processing</span>
                  </span>
                ) : null}
              </div>
              {projectName && (
                <div style={{ fontSize: "12px", color: "#94A3B8", marginTop: "2px" }}>
                  Workspace: <span style={{ color: "#E2E8F0" }}>{projectName}</span>
                </div>
              )}
            </div>
          </div>

          <button
            onClick={onClose}
            title="Close viewer"
            style={{
              width: "32px",
              height: "32px",
              borderRadius: "8px",
              backgroundColor: "transparent",
              border: "none",
              color: "#94A3B8",
              cursor: "pointer",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* ── Tab Switcher & Quick Actions ── */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "0 24px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            backgroundColor: "rgba(255, 255, 255, 0.015)",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", gap: "6px" }}>
            {[
              {
                id: "document",
                label: isImage ? "Image Preview" : isPdf ? "PDF Document" : isYoutube ? "YouTube Video" : isFigma ? "Figma Design" : "Document Preview",
                icon: isImage ? ImageIcon : isPdf ? FileText : isYoutube ? Video : isFigma ? FigmaIcon : Eye,
              },
              {
                id: "text",
                label: "Extracted Text",
                icon: AlignLeft,
              },
              {
                id: "chunks",
                label: `Vector Chunks (${source.chunk_count || 0})`,
                icon: Layers,
              },
              {
                id: "details",
                label: "Details",
                icon: HardDrive,
              },
            ].map((tab) => {
              const isActive = activeTab === tab.id;
              const TabIcon = tab.icon;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id as any)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "6px",
                    padding: "11px 14px",
                    border: "none",
                    borderBottom: isActive ? "2px solid #7C5CFC" : "2px solid transparent",
                    backgroundColor: "transparent",
                    color: isActive ? "#FFFFFF" : "#71717A",
                    fontSize: "13px",
                    fontWeight: isActive ? 600 : 500,
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                >
                  <TabIcon size={14} color={isActive ? "#A78BFA" : "#71717A"} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Quick Actions (Zoom for images, Copy text, Download file) */}
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            {activeTab === "document" && isImage && fileBlobUrl && (
              <div style={{ display: "flex", alignItems: "center", gap: "4px", marginRight: "8px" }}>
                <button
                  onClick={() => setZoomLevel((z) => Math.max(z - 25, 50))}
                  title="Zoom out"
                  style={{
                    padding: "5px",
                    borderRadius: "6px",
                    backgroundColor: "rgba(255, 255, 255, 0.04)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    color: "#A1A1AA",
                    cursor: "pointer",
                  }}
                >
                  <ZoomOut size={13} />
                </button>
                <span style={{ fontSize: "11px", color: "#94A3B8", minWidth: "38px", textAlign: "center" }}>
                  {zoomLevel}%
                </span>
                <button
                  onClick={() => setZoomLevel((z) => Math.min(z + 25, 250))}
                  title="Zoom in"
                  style={{
                    padding: "5px",
                    borderRadius: "6px",
                    backgroundColor: "rgba(255, 255, 255, 0.04)",
                    border: "1px solid rgba(255, 255, 255, 0.08)",
                    color: "#A1A1AA",
                    cursor: "pointer",
                  }}
                >
                  <ZoomIn size={13} />
                </button>
              </div>
            )}

            {contentData?.text_content && (
              <button
                onClick={handleCopyText}
                title="Copy all extracted text"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "5px 10px",
                  borderRadius: "6px",
                  backgroundColor: "rgba(255, 255, 255, 0.04)",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  color: copied ? "#10B981" : "#A1A1AA",
                  fontSize: "11px",
                  cursor: "pointer",
                }}
              >
                {copied ? <Check size={12} /> : <Copy size={12} />}
                <span>{copied ? "Copied" : "Copy Text"}</span>
              </button>
            )}

            {isLocalFile && effectiveProjectId && (
              <button
                type="button"
                onClick={handleDownloadFile}
                disabled={downloadingFile}
                title="Download original file"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "5px 11px",
                  borderRadius: "6px",
                  backgroundColor: "rgba(124, 92, 252, 0.12)",
                  border: "1px solid rgba(124, 92, 252, 0.3)",
                  color: "#A78BFA",
                  fontSize: "11px",
                  textDecoration: "none",
                  fontWeight: 600,
                  cursor: downloadingFile ? "wait" : "pointer",
                }}
              >
                <Download size={12} />
                <span>{downloadingFile ? "Downloading..." : "Download"}</span>
              </button>
            )}

            {targetUrl && (
              <a
                href={targetUrl}
                target="_blank"
                rel="noreferrer"
                title="Open original website link"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "4px",
                  padding: "5px 10px",
                  borderRadius: "6px",
                  backgroundColor: "rgba(255, 255, 255, 0.04)",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  color: "#A1A1AA",
                  fontSize: "11px",
                  textDecoration: "none",
                }}
              >
                <span>Visit Link</span>
                <ExternalLink size={11} />
              </a>
            )}
          </div>
        </div>

        {/* ── Main Viewer Content Area ── */}
        <div
          style={{
            flex: 1,
            overflowY: "auto",
            padding: "20px 24px",
            display: "flex",
            flexDirection: "column",
          }}
        >
          {/* ─────────────────────────────────────────────────────────────
              TAB 1: FORMAT-SPECIFIC VIEWER (IMAGE / PDF / YOUTUBE / TEXT)
             ───────────────────────────────────────────────────────────── */}
          {activeTab === "document" ? (
            <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
              {/* A. IMAGE VIEWER */}
              {isImage ? (
                loadingFile ? (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "360px", gap: "12px" }}>
                    <Loader2 size={28} className="animate-spin" color="#7C5CFC" />
                    <span style={{ fontSize: "13px", color: "#94A3B8" }}>Loading image preview...</span>
                  </div>
                ) : fileBlobUrl ? (
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: "rgba(0, 0, 0, 0.4)",
                      borderRadius: "12px",
                      border: "1px solid rgba(255, 255, 255, 0.08)",
                      padding: "24px",
                      overflow: "auto",
                      minHeight: "380px",
                    }}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={fileBlobUrl}
                      alt={source.name}
                      style={{
                        maxWidth: `${zoomLevel}%`,
                        maxHeight: "560px",
                        objectFit: "contain",
                        borderRadius: "8px",
                        boxShadow: "0 12px 36px rgba(0,0,0,0.5)",
                        transition: "transform 0.15s ease",
                      }}
                    />
                  </div>
                ) : (
                  <div style={{ padding: "48px 20px", textAlign: "center", color: "#94A3B8", fontSize: "13px" }}>
                    {fileLoadError || "Image preview unavailable. You can view the extracted OCR text in the Extracted Text tab."}
                  </div>
                )
              ) : null}

              {/* B. PDF EMBEDDED VIEWER */}
              {isPdf ? (
                loadingFile ? (
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "360px", gap: "12px" }}>
                    <Loader2 size={28} className="animate-spin" color="#7C5CFC" />
                    <span style={{ fontSize: "13px", color: "#94A3B8" }}>Loading PDF document...</span>
                  </div>
                ) : fileBlobUrl ? (
                  <div
                    style={{
                      flex: 1,
                      display: "flex",
                      flexDirection: "column",
                      borderRadius: "12px",
                      overflow: "hidden",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      minHeight: "540px",
                    }}
                  >
                    <iframe
                      src={`${fileBlobUrl}#toolbar=1&navpanes=0`}
                      title={source.name}
                      style={{
                        width: "100%",
                        height: "100%",
                        minHeight: "540px",
                        border: "none",
                        backgroundColor: "#1F2430",
                      }}
                    />
                  </div>
                ) : (
                  <div style={{ padding: "48px 20px", textAlign: "center", color: "#94A3B8", fontSize: "13px" }}>
                    {fileLoadError || "PDF preview could not be rendered in-browser. Please view the parsed text or download the original file."}
                  </div>
                )
              ) : null}

              {/* C. YOUTUBE EMBEDDED VIEWER */}
              {isYoutube ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  {youtubeVideoId ? (
                    <div
                      style={{
                        position: "relative",
                        paddingBottom: "56.25%",
                        height: 0,
                        overflow: "hidden",
                        borderRadius: "12px",
                        border: "1px solid rgba(255, 255, 255, 0.1)",
                      }}
                    >
                      <iframe
                        src={`https://www.youtube.com/embed/${youtubeVideoId}`}
                        title={source.name}
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                        allowFullScreen
                        style={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: "100%",
                          height: "100%",
                          border: "none",
                        }}
                      />
                    </div>
                  ) : (
                    <div style={{ padding: "32px", textAlign: "center", color: "#94A3B8" }}>
                      Invalid YouTube URL.
                    </div>
                  )}

                  {/* Transcript preview beneath video */}
                  {contentData?.text_content && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <span style={{ fontSize: "12px", fontWeight: 600, color: "#94A3B8", textTransform: "uppercase" }}>
                        Ingested Video Transcript
                      </span>
                      <div
                        style={{
                          padding: "16px",
                          borderRadius: "10px",
                          backgroundColor: "rgba(255, 255, 255, 0.02)",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          maxHeight: "220px",
                          overflowY: "auto",
                          fontSize: "13px",
                          lineHeight: 1.6,
                          color: "#E2E8F0",
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        {contentData.text_content}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}

              {/* D. WEBSITE URL VIEWER */}
              {isUrl && !isYoutube ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "14px", flex: 1 }}>
                  <div
                    style={{
                      padding: "14px 16px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(13, 148, 136, 0.1)",
                      border: "1px solid rgba(13, 148, 136, 0.25)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
                      <Globe size={16} color="#10B981" />
                      <span
                        style={{
                          fontSize: "13px",
                          color: "#FFFFFF",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {targetUrl || source.name}
                      </span>
                    </div>
                    {targetUrl && (
                      <a
                        href={targetUrl}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "5px 10px",
                          borderRadius: "6px",
                          backgroundColor: "rgba(255, 255, 255, 0.08)",
                          color: "#FFFFFF",
                          fontSize: "12px",
                          textDecoration: "none",
                        }}
                      >
                        <span>Open Website</span>
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>

                  {/* Scraped Content Preview */}
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "8px" }}>
                    <span style={{ fontSize: "12px", fontWeight: 600, color: "#94A3B8", textTransform: "uppercase" }}>
                      Scraped Web Content
                    </span>
                    <div
                      style={{
                        padding: "18px 20px",
                        borderRadius: "10px",
                        backgroundColor: "rgba(255, 255, 255, 0.02)",
                        border: "1px solid rgba(255, 255, 255, 0.08)",
                        maxHeight: "440px",
                        overflowY: "auto",
                        fontSize: "13px",
                        lineHeight: 1.7,
                        color: "#E2E8F0",
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {contentData?.text_content || "Extracting web text..."}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* E-FIGMA. FIGMA DESIGN VIEWER */}
              {isFigma ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "16px", flex: 1 }}>
                  {/* Figma file info banner */}
                  <div
                    style={{
                      padding: "14px 16px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(162, 89, 255, 0.1)",
                      border: "1px solid rgba(162, 89, 255, 0.25)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      <FigmaIcon size={18} color="#A259FF" />
                      <div style={{ minWidth: 0 }}>
                        <span
                          style={{
                            fontSize: "13px",
                            fontWeight: 600,
                            color: "#FFFFFF",
                            display: "block",
                          }}
                        >
                          {source.name}
                        </span>
                        <span
                          style={{
                            fontSize: "11px",
                            color: "#94A3B8",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                            display: "block",
                            maxWidth: "400px",
                          }}
                        >
                          {source.storage_path || "Figma Design"}
                        </span>
                      </div>
                    </div>
                    {source.storage_path && (
                      <a
                        href={`https://www.figma.com/design/${source.storage_path.split("|")[0]}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          padding: "5px 10px",
                          borderRadius: "6px",
                          backgroundColor: "rgba(255, 255, 255, 0.08)",
                          color: "#FFFFFF",
                          fontSize: "12px",
                          textDecoration: "none",
                          flexShrink: 0,
                        }}
                      >
                        <span>Open in Figma</span>
                        <ExternalLink size={12} />
                      </a>
                    )}
                  </div>

                  {/* Figma Snapshot Image */}
                  {rawSnapshotUrl && (
                    <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{ fontSize: "12px", fontWeight: 600, color: "#94A3B8", textTransform: "uppercase" }}>
                          Design Snapshot
                        </span>
                        {snapshotUrl && (
                          <a
                            href={snapshotUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: "4px",
                              fontSize: "12px",
                              color: "#A259FF",
                              textDecoration: "none",
                            }}
                          >
                            <ExternalLink size={12} />
                            <span>Open full size</span>
                          </a>
                        )}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: "rgba(0, 0, 0, 0.4)",
                          borderRadius: "12px",
                          border: "1px solid rgba(255, 255, 255, 0.08)",
                          padding: "24px",
                          overflow: "auto",
                          minHeight: "280px",
                          maxHeight: "420px",
                        }}
                      >
                        {loadingSnapshot ? (
                          <span style={{ fontSize: "13px", color: "#94A3B8" }}>Loading snapshot...</span>
                        ) : snapshotError ? (
                          <span style={{ fontSize: "13px", color: "#94A3B8" }}>Snapshot unavailable.</span>
                        ) : snapshotUrl ? (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={snapshotUrl}
                            alt={`Figma snapshot: ${source.name}`}
                            style={{
                              maxWidth: "100%",
                              maxHeight: "380px",
                              objectFit: "contain",
                              borderRadius: "8px",
                              boxShadow: "0 12px 36px rgba(0,0,0,0.5)",
                            }}
                          />
                        ) : null}
                      </div>
                    </div>
                  )}

                  {/* Extracted Design Data Preview */}
                  <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "8px" }}>
                    <span style={{ fontSize: "12px", fontWeight: 600, color: "#94A3B8", textTransform: "uppercase" }}>
                      Extracted Design Content
                    </span>
                    
                    {/* Design token badges */}
                    {contentData?.text_content && (
                      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                        {(() => {
                          const text = contentData.text_content;
                          const colorCount = (text.match(/- Color: #[0-9a-fA-F]{6}/g) || []).length;
                          const fontCount = (text.match(/- Font:/g) || []).length;
                          const sectionCount = (text.match(/^## /gm) || []).length;
                          return (
                            <>
                              {sectionCount > 0 && (
                                <span style={{
                                  fontFamily: "'JetBrains Mono', monospace",
                                  fontSize: "10px",
                                  color: "#A259FF",
                                  backgroundColor: "rgba(162, 89, 255, 0.12)",
                                  border: "1px solid rgba(162, 89, 255, 0.25)",
                                  padding: "3px 8px",
                                  borderRadius: "6px",
                                }}>
                                  {sectionCount} Components
                                </span>
                              )}
                              {colorCount > 0 && (
                                <span style={{
                                  fontFamily: "'JetBrains Mono', monospace",
                                  fontSize: "10px",
                                  color: "#F472B6",
                                  backgroundColor: "rgba(244, 114, 182, 0.12)",
                                  border: "1px solid rgba(244, 114, 182, 0.25)",
                                  padding: "3px 8px",
                                  borderRadius: "6px",
                                }}>
                                  {colorCount} Colors
                                </span>
                              )}
                              {fontCount > 0 && (
                                <span style={{
                                  fontFamily: "'JetBrains Mono', monospace",
                                  fontSize: "10px",
                                  color: "#38BDF8",
                                  backgroundColor: "rgba(56, 189, 248, 0.12)",
                                  border: "1px solid rgba(56, 189, 248, 0.25)",
                                  padding: "3px 8px",
                                  borderRadius: "6px",
                                }}>
                                  {fontCount} Fonts
                                </span>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    )}

                    <div
                      style={{
                        padding: "18px 20px",
                        borderRadius: "10px",
                        backgroundColor: "rgba(255, 255, 255, 0.02)",
                        border: "1px solid rgba(255, 255, 255, 0.08)",
                        maxHeight: "320px",
                        overflowY: "auto",
                        fontSize: "13px",
                        lineHeight: 1.7,
                        color: "#E2E8F0",
                        whiteSpace: "pre-wrap",
                      }}
                    >
                      {contentData?.text_content || (
                        <div style={{ padding: "24px", textAlign: "center", color: "#71717A" }}>
                          {loadingContent ? "Extracting Figma design data..." : "No extracted content available."}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ) : null}

              {/* F. PLAIN TEXT / NOTES / OTHER DOCUMENTS (DOCX, PPTX, etc.) */}
              {!isImage && !isPdf && !isYoutube && !isUrl && !isFigma ? (
                <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: "10px" }}>
                  <div
                    style={{
                      flex: 1,
                      backgroundColor: "rgba(255, 255, 255, 0.02)",
                      border: "1px solid rgba(255, 255, 255, 0.08)",
                      borderRadius: "12px",
                      padding: "20px 24px",
                      fontFamily: isText ? "'JetBrains Mono', monospace" : "inherit",
                      fontSize: "13px",
                      lineHeight: 1.7,
                      color: "#E2E8F0",
                      whiteSpace: "pre-wrap",
                      wordBreak: "break-word",
                      overflowY: "auto",
                      maxHeight: "560px",
                    }}
                  >
                    {contentData?.text_content || (
                      <div style={{ padding: "40px", textAlign: "center", color: "#71717A" }}>
                        {loadingContent ? "Extracting document content..." : "No parsed text available."}
                      </div>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
          ) : activeTab === "text" ? (
            /* ─────────────────────────────────────────────────────────────
                TAB 2: RAW PARSED TEXT WITH METRICS
               ───────────────────────────────────────────────────────────── */
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <span style={{ fontSize: "12px", color: "#94A3B8" }}>
                  {contentData?.text_content ? `${contentData.text_content.split(/\s+/).length} words • ${contentData.text_content.length} characters` : ""}
                </span>
                <span
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: "11px",
                    color: "#A78BFA",
                    backgroundColor: "rgba(124, 92, 252, 0.1)",
                    padding: "2px 8px",
                    borderRadius: "4px",
                  }}
                >
                  Parsed via unstructured & PostgreSQL
                </span>
              </div>

              <div
                style={{
                  backgroundColor: "rgba(255, 255, 255, 0.02)",
                  border: "1px solid rgba(255, 255, 255, 0.08)",
                  borderRadius: "12px",
                  padding: "18px 20px",
                  fontSize: "13px",
                  lineHeight: 1.7,
                  color: "#E2E8F0",
                  whiteSpace: "pre-wrap",
                  wordBreak: "break-word",
                  fontFamily: "'JetBrains Mono', monospace",
                  maxHeight: "540px",
                  overflowY: "auto",
                }}
              >
                {contentData?.text_content || "No parsed text content found."}
              </div>
            </div>
          ) : activeTab === "chunks" ? (
            /* ─────────────────────────────────────────────────────────────
                TAB 3: VECTOR CHUNKS BREAKDOWN
               ───────────────────────────────────────────────────────────── */
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {contentData?.chunks && contentData.chunks.length > 0 ? (
                contentData.chunks.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      padding: "14px 16px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.025)",
                      border: "1px solid rgba(255, 255, 255, 0.06)",
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "8px" }}>
                      <span
                        style={{
                          fontFamily: "'JetBrains Mono', monospace",
                          fontSize: "11px",
                          fontWeight: 600,
                          color: "#A78BFA",
                          backgroundColor: "rgba(124, 92, 252, 0.12)",
                          padding: "2px 8px",
                          borderRadius: "4px",
                        }}
                      >
                        Chunk #{c.chunk_index + 1}
                      </span>
                      {c.page_number && (
                        <span style={{ fontSize: "11px", color: "#71717A" }}>
                          Page {c.page_number}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: "13px", color: "#E2E8F0", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
                      {c.content}
                    </div>
                  </div>
                ))
              ) : (
                <div style={{ padding: "48px 20px", textAlign: "center", color: "#71717A", fontSize: "13px" }}>
                  No vector chunks found for this document.
                </div>
              )}
            </div>
          ) : (
            /* ─────────────────────────────────────────────────────────────
                TAB 4: METADATA & TELEMETRY
               ───────────────────────────────────────────────────────────── */
            <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <div style={{ padding: "14px", borderRadius: "10px", backgroundColor: "rgba(255, 255, 255, 0.03)", border: "1px solid rgba(255, 255, 255, 0.08)" }}>
                  <div style={{ fontSize: "11px", color: "#71717A", textTransform: "uppercase" }}>Status</div>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px", marginTop: "4px" }}>
                    {source.status === "ready" ? (
                      <>
                        <CheckCircle2 size={15} color="#10B981" />
                        <span style={{ fontSize: "13px", fontWeight: 600, color: "#10B981" }}>Ready & Indexed</span>
                      </>
                    ) : source.status === "processing" ? (
                      <>
                        <Loader2 size={15} color="#F59E0B" style={{ animation: "spin 1s linear infinite" }} />
                        <span style={{ fontSize: "13px", fontWeight: 600, color: "#F59E0B" }}>Processing...</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle size={15} color="#EF4444" />
                        <span style={{ fontSize: "13px", fontWeight: 600, color: "#EF4444" }}>Failed</span>
                      </>
                    )}
                  </div>
                </div>

                <div style={{ padding: "14px", borderRadius: "10px", backgroundColor: "rgba(255, 255, 255, 0.03)", border: "1px solid rgba(255, 255, 255, 0.08)" }}>
                  <div style={{ fontSize: "11px", color: "#71717A", textTransform: "uppercase" }}>File Size</div>
                  <div style={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF", marginTop: "4px" }}>
                    {formatBytes(source.file_size_bytes)}
                  </div>
                </div>
              </div>

              <div style={{ padding: "14px", borderRadius: "10px", backgroundColor: "rgba(255, 255, 255, 0.03)", border: "1px solid rgba(255, 255, 255, 0.08)", fontSize: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ color: "#71717A" }}>Source ID:</span>
                  <span style={{ fontFamily: "'JetBrains Mono', monospace", color: "#94A3B8" }}>{source.id}</span>
                </div>
                {source.storage_path && (
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ color: "#71717A" }}>Storage Reference:</span>
                    {source.storage_path.startsWith("http") ? (
                      <a href={source.storage_path} target="_blank" rel="noreferrer" style={{ color: "#A78BFA", textDecoration: "none", display: "flex", alignItems: "center", gap: "4px" }}>
                        <span>{source.storage_path.slice(0, 42)}...</span>
                        <ExternalLink size={12} />
                      </a>
                    ) : (
                      <span style={{ fontFamily: "'JetBrains Mono', monospace", color: "#94A3B8" }}>
                        {source.storage_path}
                      </span>
                    )}
                  </div>
                )}
                {source.error_message && (
                  <div style={{ marginTop: "6px", padding: "8px 12px", borderRadius: "8px", backgroundColor: "rgba(239, 68, 68, 0.1)", border: "1px solid rgba(239, 68, 68, 0.25)", color: "#FCA5A5" }}>
                    Error: {source.error_message}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* ── Footer ── */}
        <div
          style={{
            padding: "16px 24px",
            borderTop: "1px solid rgba(255, 255, 255, 0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: "rgba(20, 22, 28, 0.8)",
            flexShrink: 0,
          }}
        >
          {onDelete && (
            <button
              onClick={handleDelete}
              disabled={isDeleting}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                padding: "8px 14px",
                borderRadius: "8px",
                backgroundColor: "rgba(239, 68, 68, 0.1)",
                border: "1px solid rgba(239, 68, 68, 0.25)",
                color: "#EF4444",
                fontSize: "12px",
                fontWeight: 500,
                cursor: isDeleting ? "not-allowed" : "pointer",
              }}
            >
              <Trash2 size={13} />
              <span>{isDeleting ? "Deleting..." : "Delete Source"}</span>
            </button>
          )}

          <div style={{ display: "flex", alignItems: "center", gap: "10px", marginLeft: "auto" }}>
            {onReprocess && (source.status === "failed" || source.status === "ready") && (
              <button
                onClick={handleReprocess}
                disabled={isReprocessing}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "8px 14px",
                  borderRadius: "8px",
                  backgroundColor: "rgba(255, 255, 255, 0.04)",
                  border: "1px solid rgba(255, 255, 255, 0.1)",
                  color: "#E2E8F0",
                  fontSize: "12px",
                  fontWeight: 500,
                  cursor: isReprocessing ? "not-allowed" : "pointer",
                }}
              >
                <RefreshCw size={13} className={isReprocessing ? "animate-spin" : ""} />
                <span>Re-index</span>
              </button>
            )}

            <button
              onClick={onClose}
              style={{
                padding: "8px 18px",
                borderRadius: "8px",
                backgroundColor: "rgba(124, 92, 252, 0.15)",
                border: "1px solid rgba(124, 92, 252, 0.35)",
                color: "#A78BFA",
                fontSize: "12px",
                fontWeight: 600,
                cursor: "pointer",
              }}
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
