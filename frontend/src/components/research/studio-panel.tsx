"use client";

/**
 * Studio Panel — right column of the Research Hub.
 * Grid of studio tool cards; generates content in a drawer/modal.
 */

import { useState } from "react";
import {
  BookOpen, HelpCircle, Network, Building2, Layers, FileBarChart,
  Loader2, X, Sparkles, Copy, Check, ChevronRight,
} from "lucide-react";

interface StudioPanelProps {
  selectedSourceIds: string[];
  onGenerate: (tool: string, topic?: string) => Promise<string>;
}

const TOOLS = [
  {
    id: "study_guide",
    name: "Study Guide",
    description: "Comprehensive study material",
    icon: BookOpen,
    color: "#7C3AED",
    gradient: "linear-gradient(135deg, #7C3AED, #5B21B6)",
  },
  {
    id: "quiz",
    name: "Quiz & Test",
    description: "Auto-generated questions",
    icon: HelpCircle,
    color: "#0891B2",
    gradient: "linear-gradient(135deg, #0891B2, #0E7490)",
  },
  {
    id: "mind_map",
    name: "Mind Map",
    description: "Visual knowledge map",
    icon: Network,
    color: "#059669",
    gradient: "linear-gradient(135deg, #059669, #047857)",
  },
  {
    id: "architecture_doc",
    name: "Architecture Doc",
    description: "Technical system overview",
    icon: Building2,
    color: "#D97706",
    gradient: "linear-gradient(135deg, #D97706, #B45309)",
  },
  {
    id: "flashcards",
    name: "Flashcards",
    description: "Spaced repetition cards",
    icon: Layers,
    color: "#DB2777",
    gradient: "linear-gradient(135deg, #DB2777, #BE185D)",
  },
  {
    id: "briefing",
    name: "Briefing Doc",
    description: "Executive summary",
    icon: FileBarChart,
    color: "#6366F1",
    gradient: "linear-gradient(135deg, #6366F1, #4F46E5)",
  },
];

export function StudioPanel({ selectedSourceIds, onGenerate }: StudioPanelProps) {
  const [activeTool, setActiveTool] = useState<string | null>(null);
  const [generating, setGenerating] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [topic, setTopic] = useState("");
  const [copied, setCopied] = useState(false);

  const handleGenerate = async (toolId: string) => {
    setActiveTool(toolId);
    setGenerating(true);
    setResult(null);
    try {
      const content = await onGenerate(toolId, topic || undefined);
      setResult(content);
    } catch {
      setResult("⚠️ Generation failed. Please try again.");
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = () => {
    if (result) {
      navigator.clipboard.writeText(result);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const tool = TOOLS.find(t => t.id === activeTool);

  return (
    <div style={{
      display: "flex", flexDirection: "column", height: "100%",
      borderLeft: "1px solid var(--border)", backgroundColor: "var(--surface)",
    }}>
      {/* Header */}
      <div style={{
        padding: "16px", borderBottom: "1px solid var(--border)", flexShrink: 0,
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <Sparkles size={14} color="#7C3AED" />
          <h2 style={{ fontSize: "13px", fontWeight: 700, color: "var(--text)", margin: 0 }}>
            Studio
          </h2>
        </div>
        <p style={{ fontSize: "11px", color: "var(--text-muted)", margin: "2px 0 0" }}>
          Generate study materials
        </p>
      </div>

      {/* Content */}
      <div style={{ flex: 1, overflowY: "auto", padding: "12px" }}>
        {!activeTool && (
          <>
            {/* Optional topic */}
            <div style={{ marginBottom: "12px" }}>
              <input
                className="input"
                placeholder="Focus topic (optional)..."
                value={topic}
                onChange={e => setTopic(e.target.value)}
                style={{ fontSize: "12px" }}
              />
            </div>

            {/* Tool grid */}
            <div style={{
              display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px",
            }}>
              {TOOLS.map(t => {
                const ToolIcon = t.icon;
                const disabled = selectedSourceIds.length === 0;
                return (
                  <button
                    key={t.id}
                    disabled={disabled}
                    onClick={() => handleGenerate(t.id)}
                    style={{
                      display: "flex", flexDirection: "column", alignItems: "flex-start",
                      padding: "14px 12px", borderRadius: "10px",
                      border: "1px solid var(--border)", cursor: disabled ? "not-allowed" : "pointer",
                      backgroundColor: "transparent",
                      transition: "all 0.15s ease",
                      opacity: disabled ? 0.4 : 1,
                      textAlign: "left",
                    }}
                    onMouseEnter={e => {
                      if (!disabled) {
                        (e.currentTarget).style.borderColor = `${t.color}50`;
                        (e.currentTarget).style.backgroundColor = `${t.color}08`;
                      }
                    }}
                    onMouseLeave={e => {
                      (e.currentTarget).style.borderColor = "var(--border)";
                      (e.currentTarget).style.backgroundColor = "transparent";
                    }}
                  >
                    <div style={{
                      width: "28px", height: "28px", borderRadius: "7px",
                      background: t.gradient,
                      display: "flex", alignItems: "center", justifyContent: "center",
                      marginBottom: "8px",
                    }}>
                      <ToolIcon size={14} color="white" />
                    </div>
                    <span style={{
                      fontSize: "12px", fontWeight: 600, color: "var(--text)", lineHeight: 1.3,
                    }}>
                      {t.name}
                    </span>
                    <span style={{
                      fontSize: "10px", color: "var(--text-subtle)", marginTop: "2px",
                    }}>
                      {t.description}
                    </span>
                  </button>
                );
              })}
            </div>

            {selectedSourceIds.length === 0 && (
              <p style={{
                fontSize: "11px", color: "var(--text-subtle)",
                textAlign: "center", marginTop: "16px",
              }}>
                Select sources to enable studio tools
              </p>
            )}
          </>
        )}

        {/* Result view */}
        {activeTool && (
          <div style={{ animation: "slideUp 0.25s ease-out" }}>
            {/* Tool header */}
            <div style={{
              display: "flex", alignItems: "center", justifyContent: "space-between",
              marginBottom: "12px",
            }}>
              <button
                onClick={() => { setActiveTool(null); setResult(null); }}
                className="btn-ghost"
                style={{ fontSize: "11px", padding: "4px 8px" }}
              >
                ← Back
              </button>
              {result && (
                <button
                  onClick={handleCopy}
                  className="btn-ghost"
                  style={{ fontSize: "11px", padding: "4px 8px" }}
                >
                  {copied ? <Check size={12} color="#059669" /> : <Copy size={12} />}
                  {copied ? "Copied" : "Copy"}
                </button>
              )}
            </div>

            {tool && (
              <div style={{
                display: "flex", alignItems: "center", gap: "10px",
                marginBottom: "16px",
              }}>
                <div style={{
                  width: "32px", height: "32px", borderRadius: "8px",
                  background: tool.gradient,
                  display: "flex", alignItems: "center", justifyContent: "center",
                }}>
                  <tool.icon size={16} color="white" />
                </div>
                <div>
                  <p style={{ fontSize: "13px", fontWeight: 600, color: "var(--text)", margin: 0 }}>
                    {tool.name}
                  </p>
                  {topic && (
                    <p style={{ fontSize: "11px", color: "var(--text-muted)", margin: 0 }}>
                      Topic: {topic}
                    </p>
                  )}
                </div>
              </div>
            )}

            {generating && (
              <div style={{
                display: "flex", flexDirection: "column", alignItems: "center",
                padding: "40px 20px", gap: "12px",
              }}>
                <Loader2 size={24} style={{ animation: "spin 1s linear infinite", color: tool?.color || "#7C3AED" }} />
                <p style={{ fontSize: "12px", color: "var(--text-muted)" }}>
                  Generating {tool?.name?.toLowerCase()}...
                </p>
              </div>
            )}

            {result && (
              <div
                className="chat-content"
                style={{
                  fontSize: "12px", lineHeight: 1.7, color: "var(--text)",
                  padding: "12px", borderRadius: "10px",
                  backgroundColor: "var(--surface-2)",
                  border: "1px solid var(--border)",
                  whiteSpace: "pre-wrap",
                }}
                dangerouslySetInnerHTML={{ __html: formatMarkdown(result) }}
              />
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function formatMarkdown(text: string): string {
  return text
    .replace(/### (.+)/g, '<h3 style="font-size:13px;font-weight:700;margin:12px 0 4px;color:var(--text)">$1</h3>')
    .replace(/## (.+)/g, '<h2 style="font-size:14px;font-weight:700;margin:14px 0 6px;color:var(--text)">$1</h2>')
    .replace(/# (.+)/g, '<h1 style="font-size:16px;font-weight:700;margin:16px 0 8px;color:var(--text)">$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code style="background:var(--surface);padding:1px 4px;border-radius:3px;font-size:0.85em">$1</code>')
    .replace(/\[(\d+)\]/g, '<span class="citation-chip">[$1]</span>')
    .replace(/\n/g, "<br />");
}
