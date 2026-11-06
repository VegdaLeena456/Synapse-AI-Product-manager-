"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  FileText, Globe, Video, StickyNote, Upload,
  X, Check, Lock, Loader2, AlertCircle, Sparkles,
  CloudUpload, CheckCircle2, ChevronDown, Layers
} from "lucide-react";
import { FigmaIcon } from "@/components/icons/figma-icon";
import { sourcesAPI, projectsAPI } from "@/lib/api";

export type SourceTypeKey = "upload" | "url" | "youtube" | "text" | "figma";

interface SourceTypeOption {
  key: SourceTypeKey;
  title: string;
  subtitle: string;
  icon: React.ElementType;
  color: string;
  badge?: string;
}

const SOURCE_TYPE_OPTIONS: SourceTypeOption[] = [
  {
    key: "upload",
    title: "Upload Files",
    subtitle: "PDF, DOCX, TXT, CSV, PPTX up to 50MB",
    icon: Upload,
    color: "#8B5CF6",
  },
  {
    key: "url",
    title: "Add Website URL",
    subtitle: "Crawl web pages or arXiv abstracts",
    icon: Globe,
    color: "#10B981",
  },
  {
    key: "youtube",
    title: "Add YouTube Video",
    subtitle: "Extract transcripts & audio insights",
    icon: Video,
    color: "#EF4444",
  },
  {
    key: "text",
    title: "Paste Text / Notes",
    subtitle: "Raw notes, scratchpads, prompt snippets",
    icon: StickyNote,
    color: "#F59E0B",
  },
  {
    key: "figma",
    title: "Import Figma Design",
    subtitle: "Extract screens, components & design tokens",
    icon: FigmaIcon,
    color: "#A259FF",
    badge: "NEW",
  },
];

const ACCEPTED_EXTENSIONS = [
  ".pdf", ".docx", ".doc", ".txt", ".md", ".markdown",
  ".ppt", ".pptx", ".xls", ".xlsx", ".xlsm", ".csv", ".tsv",
  ".html", ".htm", ".rtf", ".odt", ".epub", ".eml", ".json",
  ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tiff"
].join(",");

export interface AddSourceModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId?: string;
  projectName?: string;
  onSourceAdded?: (source: any) => void;
}

export function AddSourceModal({
  isOpen,
  onClose,
  projectId,
  projectName,
  onSourceAdded,
}: AddSourceModalProps) {
  const [selectedType, setSelectedType] = useState<SourceTypeKey>("upload");

  // Project selection for Knowledge Base usage
  const [targetProjectId, setTargetProjectId] = useState<string>(projectId || "");
  const [projectsList, setProjectsList] = useState<{ id: string; name: string }[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);

  // Form states
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [customFileName, setCustomFileName] = useState("");
  const [urlInput, setUrlInput] = useState("");
  const [urlName, setUrlName] = useState("");
  const [youtubeInput, setYoutubeInput] = useState("");
  const [youtubeName, setYoutubeName] = useState("");
  const [textTitle, setTextTitle] = useState("");
  const [textContent, setTextContent] = useState("");
  const [figmaUrl, setFigmaUrl] = useState("");
  const [figmaName, setFigmaName] = useState("");

  // Submission & drag states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sync targetProjectId when prop changes
  useEffect(() => {
    if (projectId) {
      setTargetProjectId(projectId);
    }
  }, [projectId]);

  // Load projects if not passed in directly (e.g. from Knowledge Base)
  useEffect(() => {
    if (isOpen && !projectId) {
      setLoadingProjects(true);
      projectsAPI.list()
        .then((data) => {
          setProjectsList(data || []);
          if (data && data.length > 0 && !targetProjectId) {
            setTargetProjectId(data[0].id);
          }
        })
        .catch((err) => console.error("Failed to load projects list:", err))
        .finally(() => setLoadingProjects(false));
    }
  }, [isOpen, projectId, targetProjectId]);

  // Reset form when modal opens
  useEffect(() => {
    if (isOpen) {
      setErrorMessage(null);
      setSelectedFile(null);
      setCustomFileName("");
      setUrlInput("");
      setUrlName("");
      setYoutubeInput("");
      setYoutubeName("");
      setTextTitle("");
      setTextContent("");
      setFigmaUrl("");
      setFigmaName("");
    }
  }, [isOpen]);

  // File drag & drop handlers
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const files = e.dataTransfer.files;
    if (files && files.length > 0) {
      setSelectedFile(files[0]);
      setCustomFileName(files[0].name.replace(/\.[^/.]+$/, ""));
      setErrorMessage(null);
    }
  }, []);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      setSelectedFile(files[0]);
      setCustomFileName(files[0].name.replace(/\.[^/.]+$/, ""));
      setErrorMessage(null);
    }
  };

  // Submit Handler
  const handleSubmit = async () => {
    if (!targetProjectId) {
      setErrorMessage("Please select a target project for this source.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      let createdSource: any = null;

      if (selectedType === "upload") {
        if (!selectedFile) {
          throw new Error("Please select a file to upload.");
        }
        createdSource = await sourcesAPI.uploadFile(
          targetProjectId,
          selectedFile,
          customFileName.trim() || undefined
        );
      } else if (selectedType === "url") {
        if (!urlInput.trim()) {
          throw new Error("Please enter a valid website URL.");
        }
        createdSource = await sourcesAPI.addUrl(
          targetProjectId,
          urlInput.trim(),
          urlName.trim() || undefined
        );
      } else if (selectedType === "youtube") {
        if (!youtubeInput.trim()) {
          throw new Error("Please enter a YouTube video URL.");
        }
        createdSource = await sourcesAPI.addUrl(
          targetProjectId,
          youtubeInput.trim(),
          youtubeName.trim() || undefined
        );
      } else if (selectedType === "text") {
        if (!textTitle.trim()) {
          throw new Error("Please enter a note title.");
        }
        if (!textContent.trim()) {
          throw new Error("Please enter note content.");
        }
        createdSource = await sourcesAPI.addText(
          targetProjectId,
          textTitle.trim(),
          textContent.trim()
        );
      } else if (selectedType === "figma") {
        if (!figmaUrl.trim()) {
          throw new Error("Please enter a Figma design URL.");
        }
        if (!figmaName.trim()) {
          throw new Error("Please enter a name for this Figma design.");
        }
        createdSource = await sourcesAPI.addFigma(
          targetProjectId,
          figmaUrl.trim(),
          figmaName.trim()
        );
      }

      if (createdSource && onSourceAdded) {
        onSourceAdded(createdSource);
      }

      onClose();
    } catch (err: any) {
      console.error("Failed to add source:", err);
      setErrorMessage(err.message || "Failed to add source. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const currentProjectDisplay =
    projectName ||
    projectsList.find((p) => p.id === targetProjectId)?.name ||
    "Knowledge Base";

  const isFormValid =
    Boolean(targetProjectId) &&
    ((selectedType === "upload" && selectedFile !== null) ||
      (selectedType === "url" && urlInput.trim().length > 0) ||
      (selectedType === "youtube" && youtubeInput.trim().length > 0) ||
      (selectedType === "text" && textTitle.trim().length > 0 && textContent.trim().length > 0) ||
      (selectedType === "figma" && figmaUrl.trim().length > 0 && figmaName.trim().length > 0));

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        backgroundColor: "rgba(0, 0, 0, 0.75)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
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
          maxWidth: "672px",
          backgroundColor: "#14161C",
          border: "1px solid rgba(255, 255, 255, 0.12)",
          borderRadius: "16px",
          boxShadow: "0 24px 64px -12px rgba(0, 0, 0, 0.8), 0 0 32px rgba(124, 92, 252, 0.12)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          animation: "scaleIn 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── Modal Header ── */}
        <div
          style={{
            padding: "20px 24px",
            borderBottom: "1px solid rgba(255, 255, 255, 0.08)",
            display: "flex",
            alignItems: "flex-start",
            justifyContent: "space-between",
            gap: "16px",
          }}
        >
          <div style={{ display: "flex", alignItems: "flex-start", gap: "14px" }}>
            {/* Header Icon Badge */}
            <div
              style={{
                width: "40px",
                height: "40px",
                borderRadius: "10px",
                backgroundColor: "rgba(124, 92, 252, 0.14)",
                border: "1px solid rgba(124, 92, 252, 0.3)",
                color: "#A78BFA",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                marginTop: "2px",
              }}
            >
              <FileText size={20} />
            </div>

            <div>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
                <h3
                  style={{
                    fontFamily: "'Space Grotesk', sans-serif",
                    fontSize: "18px",
                    fontWeight: 700,
                    color: "#FFFFFF",
                    margin: 0,
                    letterSpacing: "-0.01em",
                  }}
                >
                  Add Source
                </h3>
                <span
                  style={{
                    fontFamily: "'JetBrains Mono', monospace",
                    fontSize: "11px",
                    fontWeight: 600,
                    color: "#48F1E5",
                    backgroundColor: "rgba(72, 241, 229, 0.1)",
                    border: "1px solid rgba(72, 241, 229, 0.25)",
                    padding: "2px 10px",
                    borderRadius: "9999px",
                    letterSpacing: "0.02em",
                  }}
                >
                  {currentProjectDisplay}
                </span>
              </div>
              <p
                style={{
                  fontSize: "13px",
                  color: "#94A3B8",
                  margin: "4px 0 0",
                  lineHeight: 1.4,
                }}
              >
                Connect documents, links, or notes to ground your AI research
              </p>
            </div>
          </div>

          {/* Close Button */}
          <button
            onClick={onClose}
            title="Close dialog"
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
              transition: "all 0.15s ease",
            }}
            onMouseEnter={(e) => {
              (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255, 255, 255, 0.08)";
              (e.currentTarget as HTMLElement).style.color = "#FFFFFF";
            }}
            onMouseLeave={(e) => {
              (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
              (e.currentTarget as HTMLElement).style.color = "#94A3B8";
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* ── Modal Body ── */}
        <div
          style={{
            padding: "24px",
            display: "flex",
            flexDirection: "column",
            gap: "22px",
            maxHeight: "calc(88vh - 140px)",
            overflowY: "auto",
          }}
        >
          {/* Target Project Dropdown (if multiple projects & not pre-locked) */}
          {!projectId && (
            <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
              <label
                style={{
                  fontSize: "11px",
                  fontWeight: 700,
                  letterSpacing: "0.08em",
                  color: "#71717A",
                  textTransform: "uppercase",
                }}
              >
                Destination Project
              </label>
              {loadingProjects ? (
                <div style={{ fontSize: "12px", color: "#94A3B8" }}>Loading projects...</div>
              ) : projectsList.length === 0 ? (
                <div style={{ fontSize: "12px", color: "#EF4444" }}>
                  No active projects found. Please create a project first.
                </div>
              ) : (
                <div style={{ position: "relative" }}>
                  <select
                    value={targetProjectId}
                    onChange={(e) => setTargetProjectId(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#E2E8F0",
                      fontSize: "13px",
                      fontWeight: 500,
                      outline: "none",
                      cursor: "pointer",
                      appearance: "none",
                    }}
                  >
                    {projectsList.map((p) => (
                      <option key={p.id} value={p.id} style={{ backgroundColor: "#14161C", color: "#E2E8F0" }}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    color="#94A3B8"
                    style={{
                      position: "absolute",
                      right: "12px",
                      top: "50%",
                      transform: "translateY(-50%)",
                      pointerEvents: "none",
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Section: Select Source Type */}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <span
              style={{
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: "#71717A",
                textTransform: "uppercase",
              }}
            >
              Select Source Type
            </span>

            {/* 2-column Grid of Source Types */}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "10px",
              }}
            >
              {SOURCE_TYPE_OPTIONS.map((opt) => {
                const isSelected = selectedType === opt.key;
                const Icon = opt.icon;

                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setSelectedType(opt.key);
                      setErrorMessage(null);
                    }}
                    style={{
                      position: "relative",
                      display: "flex",
                      alignItems: "flex-start",
                      gap: "12px",
                      padding: "12px 14px",
                      borderRadius: "12px",
                      backgroundColor: isSelected
                        ? "rgba(124, 92, 252, 0.09)"
                        : "rgba(255, 255, 255, 0.035)",
                      border: isSelected
                        ? "1.5px solid rgba(124, 92, 252, 0.75)"
                        : "1px solid rgba(255, 255, 255, 0.08)",
                      cursor: "pointer",
                      textAlign: "left",
                      transition: "all 0.15s ease",
                      boxShadow: isSelected
                        ? "0 0 16px -4px rgba(124, 92, 252, 0.4)"
                        : "none",
                    }}
                    onMouseEnter={(e) => {
                      if (!isSelected) {
                        (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255, 255, 255, 0.06)";
                        (e.currentTarget as HTMLElement).style.borderColor = "rgba(255, 255, 255, 0.15)";
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isSelected) {
                        (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255, 255, 255, 0.035)";
                        (e.currentTarget as HTMLElement).style.borderColor = "rgba(255, 255, 255, 0.08)";
                      }
                    }}
                  >
                    {/* Icon container */}
                    <div
                      style={{
                        width: "32px",
                        height: "32px",
                        borderRadius: "8px",
                        backgroundColor: isSelected
                          ? "rgba(124, 92, 252, 0.2)"
                          : `${opt.color}15`,
                        color: isSelected ? "#A78BFA" : opt.color,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        flexShrink: 0,
                      }}
                    >
                      <Icon size={16} />
                    </div>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: "13px",
                          fontWeight: 600,
                          color: isSelected ? "#FFFFFF" : "#E2E8F0",
                          lineHeight: 1.3,
                        }}
                      >
                        {opt.title}
                      </div>
                      <div
                        style={{
                          fontSize: "11px",
                          color: "#71717A",
                          marginTop: "2px",
                          lineHeight: 1.3,
                        }}
                      >
                        {opt.subtitle}
                      </div>
                    </div>

                    {/* Top right checkmark if selected */}
                    {isSelected && (
                      <div
                        style={{
                          position: "absolute",
                          top: "10px",
                          right: "10px",
                          color: "#A78BFA",
                        }}
                      >
                        <CheckCircle2 size={15} />
                      </div>
                    )}

                    {/* Badge (e.g. "NEW") */}
                    {opt.badge && !isSelected && (
                      <div
                        style={{
                          position: "absolute",
                          top: "8px",
                          right: "8px",
                          fontFamily: "'JetBrains Mono', monospace",
                          fontSize: "9px",
                          fontWeight: 700,
                          color: "#FFFFFF",
                          backgroundColor: opt.color,
                          padding: "1px 6px",
                          borderRadius: "4px",
                          letterSpacing: "0.04em",
                        }}
                      >
                        {opt.badge}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ── Active Input Section ── */}
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {/* 1. UPLOAD FILES VIEW */}
            {selectedType === "upload" && (
              <>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    color: "#71717A",
                    textTransform: "uppercase",
                  }}
                >
                  Upload Files
                </span>

                <div
                  onDragOver={handleDragOver}
                  onDragLeave={handleDragLeave}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    border: isDragging
                      ? "1.5px dashed #A78BFA"
                      : "1.5px dashed rgba(124, 92, 252, 0.4)",
                    backgroundColor: isDragging
                      ? "rgba(124, 92, 252, 0.08)"
                      : "rgba(124, 92, 252, 0.025)",
                    borderRadius: "14px",
                    padding: "28px 20px",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: "12px",
                    cursor: "pointer",
                    transition: "all 0.2s ease",
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ACCEPTED_EXTENSIONS}
                    onChange={handleFileSelect}
                    style={{ display: "none" }}
                  />

                  <div
                    style={{
                      width: "44px",
                      height: "44px",
                      borderRadius: "50%",
                      backgroundColor: "rgba(124, 92, 252, 0.15)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      color: "#A78BFA",
                    }}
                  >
                    <CloudUpload size={22} />
                  </div>

                  <div style={{ textAlign: "center" }}>
                    <div style={{ fontSize: "14px", fontWeight: 600, color: "#FFFFFF" }}>
                      <span style={{ color: "#A78BFA" }}>Click to upload</span> or drag and drop files here
                    </div>
                    <div style={{ fontSize: "12px", color: "#71717A", marginTop: "4px" }}>
                      PDF, DOCX, TXT, CSV, PPTX, Images up to 50MB per file
                    </div>
                  </div>

                  {/* Telemetry badges like in Figma */}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", marginTop: "4px", flexWrap: "wrap", justifyContent: "center" }}>
                    <span
                      style={{
                        fontFamily: "'JetBrains Mono', monospace",
                        fontSize: "10px",
                        color: "#94A3B8",
                        backgroundColor: "rgba(255, 255, 255, 0.04)",
                        border: "1px solid rgba(255, 255, 255, 0.08)",
                        padding: "3px 8px",
                        borderRadius: "6px",
                      }}
                    >
                      Auto OCR
                    </span>
                    <span
                      style={{
                        fontFamily: "'JetBrains Mono', monospace",
                        fontSize: "10px",
                        color: "#94A3B8",
                        backgroundColor: "rgba(255, 255, 255, 0.04)",
                        border: "1px solid rgba(255, 255, 255, 0.08)",
                        padding: "3px 8px",
                        borderRadius: "6px",
                      }}
                    >
                      Embedding: 1536-dim
                    </span>
                    <span
                      style={{
                        fontFamily: "'JetBrains Mono', monospace",
                        fontSize: "10px",
                        color: "#94A3B8",
                        backgroundColor: "rgba(255, 255, 255, 0.04)",
                        border: "1px solid rgba(255, 255, 255, 0.08)",
                        padding: "3px 8px",
                        borderRadius: "6px",
                      }}
                    >
                      Chunk size: 512
                    </span>
                  </div>
                </div>

                {/* Selected File Card */}
                {selectedFile && (
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      padding: "12px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(124, 92, 252, 0.08)",
                      border: "1px solid rgba(124, 92, 252, 0.3)",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      <FileText size={18} color="#A78BFA" />
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: "13px",
                            fontWeight: 600,
                            color: "#FFFFFF",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {selectedFile.name}
                        </div>
                        <div style={{ fontSize: "11px", color: "#94A3B8" }}>
                          {(selectedFile.size / 1024 / 1024).toFixed(2)} MB • Ready to ingest
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedFile(null);
                        setCustomFileName("");
                      }}
                      style={{
                        background: "none",
                        border: "none",
                        color: "#94A3B8",
                        cursor: "pointer",
                        padding: "4px",
                      }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                )}
              </>
            )}

            {/* 2. WEBSITE URL VIEW */}
            {selectedType === "url" && (
              <>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    color: "#71717A",
                    textTransform: "uppercase",
                  }}
                >
                  Add Website URL
                </span>

                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <input
                    type="url"
                    placeholder="https://example.com/article or https://arxiv.org/abs/..."
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    autoFocus
                    style={{
                      width: "100%",
                      padding: "12px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      outline: "none",
                    }}
                  />
                  <input
                    type="text"
                    placeholder="Display name (optional)"
                    value={urlName}
                    onChange={(e) => setUrlName(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      outline: "none",
                    }}
                  />
                  <div
                    style={{
                      fontSize: "11px",
                      color: "#71717A",
                      lineHeight: 1.4,
                      padding: "8px 12px",
                      borderRadius: "8px",
                      backgroundColor: "rgba(255, 255, 255, 0.02)",
                      border: "1px solid rgba(255, 255, 255, 0.05)",
                    }}
                  >
                    Synapse AI crawls web links, extracts clean article text, removes navigation clutter, and embeds semantic paragraphs.
                  </div>
                </div>
              </>
            )}

            {/* 3. YOUTUBE VIDEO VIEW */}
            {selectedType === "youtube" && (
              <>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    color: "#71717A",
                    textTransform: "uppercase",
                  }}
                >
                  Add YouTube Video
                </span>

                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <input
                    type="url"
                    placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                    value={youtubeInput}
                    onChange={(e) => setYoutubeInput(e.target.value)}
                    autoFocus
                    style={{
                      width: "100%",
                      padding: "12px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      outline: "none",
                    }}
                  />
                  <input
                    type="text"
                    placeholder="Video title (optional)"
                    value={youtubeName}
                    onChange={(e) => setYoutubeName(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      outline: "none",
                    }}
                  />
                  <div
                    style={{
                      fontSize: "11px",
                      color: "#71717A",
                      lineHeight: 1.4,
                      padding: "8px 12px",
                      borderRadius: "8px",
                      backgroundColor: "rgba(255, 255, 255, 0.02)",
                      border: "1px solid rgba(255, 255, 255, 0.05)",
                    }}
                  >
                    Synapse AI fetches English/auto-generated transcripts, groups sentences by timestamp chunks, and creates vector embeddings for precise Q&A citations.
                  </div>
                </div>
              </>
            )}

            {/* 4. PASTE TEXT / NOTES VIEW */}
            {selectedType === "text" && (
              <>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    color: "#71717A",
                    textTransform: "uppercase",
                  }}
                >
                  Paste Text / Notes
                </span>

                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <input
                    type="text"
                    placeholder="Note title (e.g. Research Summary, Meeting Takeaways...)"
                    value={textTitle}
                    onChange={(e) => setTextTitle(e.target.value)}
                    autoFocus
                    style={{
                      width: "100%",
                      padding: "11px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      outline: "none",
                    }}
                  />
                  <textarea
                    placeholder="Paste or type your notes here... (Markdown supported)"
                    value={textContent}
                    onChange={(e) => setTextContent(e.target.value)}
                    rows={6}
                    style={{
                      width: "100%",
                      padding: "12px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      outline: "none",
                      resize: "vertical",
                      fontFamily: "inherit",
                      lineHeight: 1.5,
                    }}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      fontSize: "11px",
                      color: "#71717A",
                    }}
                  >
                    <span>Markdown formatting supported</span>
                    <span>
                      {textContent.trim() ? textContent.trim().split(/\s+/).length : 0} words •{" "}
                      {textContent.length} chars
                    </span>
                  </div>
                </div>
              </>
            )}

            {/* 5. FIGMA DESIGN VIEW */}
            {selectedType === "figma" && (
              <>
                <span
                  style={{
                    fontSize: "11px",
                    fontWeight: 700,
                    letterSpacing: "0.08em",
                    color: "#71717A",
                    textTransform: "uppercase",
                  }}
                >
                  Import Figma Design
                </span>

                <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                  <input
                    type="url"
                    placeholder="https://www.figma.com/design/ABC123/... or with ?node-id=..."
                    value={figmaUrl}
                    onChange={(e) => setFigmaUrl(e.target.value)}
                    autoFocus
                    style={{
                      width: "100%",
                      padding: "12px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      outline: "none",
                    }}
                  />
                  <input
                    type="text"
                    placeholder="Design name (e.g. Homepage Mockup, Onboarding Flow...)"
                    value={figmaName}
                    onChange={(e) => setFigmaName(e.target.value)}
                    style={{
                      width: "100%",
                      padding: "10px 14px",
                      borderRadius: "10px",
                      backgroundColor: "rgba(255, 255, 255, 0.04)",
                      border: "1px solid rgba(255, 255, 255, 0.1)",
                      color: "#FFFFFF",
                      fontSize: "13px",
                      outline: "none",
                    }}
                  />

                  {/* Figma URL preview */}
                  {figmaUrl.trim() && figmaUrl.includes("figma.com") && (
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: "10px",
                        padding: "10px 14px",
                        borderRadius: "10px",
                        backgroundColor: "rgba(162, 89, 255, 0.08)",
                        border: "1px solid rgba(162, 89, 255, 0.3)",
                      }}
                    >
                      <FigmaIcon size={18} color="#A259FF" />
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: "12px",
                            fontWeight: 600,
                            color: "#FFFFFF",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {figmaName.trim() || "Figma Design"}
                        </div>
                        <div
                          style={{
                            fontSize: "11px",
                            color: "#94A3B8",
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {figmaUrl.trim()}
                        </div>
                      </div>
                    </div>
                  )}

                  <div
                    style={{
                      fontSize: "11px",
                      color: "#71717A",
                      lineHeight: 1.4,
                      padding: "8px 12px",
                      borderRadius: "8px",
                      backgroundColor: "rgba(255, 255, 255, 0.02)",
                      border: "1px solid rgba(255, 255, 255, 0.05)",
                    }}
                  >
                    Synapse AI extracts design structure, text content, component hierarchy, colors, typography tokens, and generates a visual snapshot for preview. Supports full files and specific frames via <code style={{ color: "#A259FF" }}>?node-id=</code> parameter.
                  </div>

                  {/* Capability badges */}
                  <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
                    {["Structure", "Text", "Colors", "Typography", "Snapshot"].map((cap) => (
                      <span
                        key={cap}
                        style={{
                          fontFamily: "'JetBrains Mono', monospace",
                          fontSize: "10px",
                          color: "#A259FF",
                          backgroundColor: "rgba(162, 89, 255, 0.1)",
                          border: "1px solid rgba(162, 89, 255, 0.2)",
                          padding: "3px 8px",
                          borderRadius: "6px",
                        }}
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Error Banner */}
          {errorMessage && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "8px",
                padding: "10px 14px",
                borderRadius: "10px",
                backgroundColor: "rgba(239, 68, 68, 0.12)",
                border: "1px solid rgba(239, 68, 68, 0.3)",
                color: "#FCA5A5",
                fontSize: "12px",
              }}
            >
              <AlertCircle size={15} style={{ flexShrink: 0 }} />
              <span>{errorMessage}</span>
            </div>
          )}
        </div>

        {/* ── Modal Footer ── */}
        <div
          style={{
            padding: "16px 24px",
            borderTop: "1px solid rgba(255, 255, 255, 0.08)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: "rgba(20, 22, 28, 0.8)",
          }}
        >
          {/* Security lock notice */}
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <Lock size={13} color="#10B981" />
            <span style={{ fontSize: "11px", color: "#94A3B8" }}>
              Encrypted & private parsing
            </span>
          </div>

          {/* Actions */}
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              style={{
                padding: "8px 16px",
                borderRadius: "8px",
                backgroundColor: "rgba(255, 255, 255, 0.04)",
                border: "1px solid rgba(255, 255, 255, 0.1)",
                color: "#94A3B8",
                fontSize: "13px",
                fontWeight: 500,
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255, 255, 255, 0.08)";
                (e.currentTarget as HTMLElement).style.color = "#FFFFFF";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255, 255, 255, 0.04)";
                (e.currentTarget as HTMLElement).style.color = "#94A3B8";
              }}
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleSubmit}
              disabled={!isFormValid || isSubmitting}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "8px",
                padding: "9px 20px",
                borderRadius: "8px",
                backgroundColor: isFormValid ? "#7C3AED" : "rgba(124, 58, 237, 0.3)",
                border: "none",
                color: "#FFFFFF",
                fontSize: "13px",
                fontWeight: 600,
                cursor: isFormValid && !isSubmitting ? "pointer" : "not-allowed",
                boxShadow: isFormValid ? "0 0 20px rgba(124, 58, 237, 0.4)" : "none",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                if (isFormValid && !isSubmitting) {
                  (e.currentTarget as HTMLElement).style.backgroundColor = "#6D28D9";
                  (e.currentTarget as HTMLElement).style.boxShadow = "0 0 28px rgba(124, 58, 237, 0.6)";
                }
              }}
              onMouseLeave={(e) => {
                if (isFormValid && !isSubmitting) {
                  (e.currentTarget as HTMLElement).style.backgroundColor = "#7C3AED";
                  (e.currentTarget as HTMLElement).style.boxShadow = "0 0 20px rgba(124, 58, 237, 0.4)";
                }
              }}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} />
                  <span>Processing...</span>
                </>
              ) : (
                <>
                  <span>+</span>
                  <span>Add Source</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
