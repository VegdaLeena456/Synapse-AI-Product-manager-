"use client";

/**
 * Chat Panel — center column of the Research Hub.
 * Handles message display, streaming responses, citation chips,
 * and the chat input.
 *
 * Styled to the Synapse AI palette:
 *   - Accent #7C5CFC (purple) for user bubbles + send action
 *   - Teal var(--secondary) for source/context pills
 *   - Theme-aware neutrals via CSS variables (no hardcoded backgrounds)
 *
 * All data shown is REAL: mode info from /modes, source counts from state,
 * timestamps from message creation.
 */

import { useState, useRef, useEffect, useCallback } from "react";
import {
  Send, Loader2, Sparkles,
  ArrowUp, Copy, Check, Plus
} from "lucide-react";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { AuthenticatedImage } from "./authenticated-image";




// ── Types ─────────────────────────────────────────────────────────────────────

interface Citation {
  citation_index: number;
  chunk_id: string;
  source_id: string;
  source_name: string;
  source_type: string;
  page_number?: number;
  excerpt: string;
  section_title?: string;
}

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  citations: Citation[];
  isStreaming?: boolean;
  createdAt?: string;
  provider?: string;
  model?: string;
}

interface ModeOption {
  slug: string;
  name: string;
  icon: React.ElementType;
  color: string;
  description?: string | null;
}

interface ChatPanelProps {
  messages: ChatMessage[];
  isStreaming: boolean;
  sessionId: string | null;
  onSend: (message: string) => void;
  onCitationClick?: (citation: Citation) => void;
  activeMode: ModeOption;
  modes: ModeOption[];
  onModeChange?: (slug: string) => void;
  selectedIds: string[];
  onNewChat?: () => void;
}


// ── Helpers ───────────────────────────────────────────────────────────────────

function formatClock(iso?: string): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

// ── Component ─────────────────────────────────────────────────────────────────

export function ChatPanel({
  messages,
  isStreaming,
  sessionId,
  onSend,
  onCitationClick,
  activeMode,
  modes,          // ← add
  onModeChange,   // ← add
  selectedIds,
  onNewChat
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  console.log("ChatPanel modes:", modes, "active:", activeMode);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, isStreaming]);

  const handleSend = useCallback(() => {
    const trimmed = input.trim();
    if (!trimmed || isStreaming) return;
    onSend(trimmed);
    setInput("");
    if (inputRef.current) inputRef.current.style.height = "56px";
  }, [input, isStreaming, onSend]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Auto-resize textarea
  const handleInputChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInput(e.target.value);
    const el = e.target;
    el.style.height = "56px";
    const newHeight = Math.min(el.scrollHeight, 140);
    el.style.height = newHeight + "px";
  };

  const formatResponseWithCitations = (text: string): string => {
    return text
      .replace(/\[(\d+)\]/g, '<span class="citation-chip" style="cursor:pointer;font-size:0.7rem;padding:2px 6px;border-radius:4px;background:rgba(124,92,252,0.15);color:#A5F3FC;border:1px solid rgba(124,92,252,0.3);margin:0 2px;">[$1]</span>')
      .replace(/\n/g, "<br />");
  };

  const canSend = input.trim().length > 0 && !isStreaming;
  const hasSelectedSources = selectedIds.length > 0;
  const ModeIcon = activeMode.icon;

  // Loading state: while streaming but before the first token arrives, the
  // assistant message is an empty placeholder. Show ONE indicator (the
  // "thinking" pill) instead of an empty bubble + pill stacked together.
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
  const waitingForFirstToken =
    isStreaming && lastMsg !== null && lastMsg.role === "assistant" && lastMsg.content.length === 0;

  return (
    <div style={{
      display: "flex", flexDirection: "column", height: "100%",
      backgroundColor: "transparent",
    }}>

      {/* Context bar: real mode name + real source-selection state */}
      <div style={{
        flexShrink: 0, padding: "10px 20px",
        borderBottom: "1px solid var(--border)",
        backgroundColor: "var(--surface-container-lowest)",
      }}>
        <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
          <span style={{ fontSize: "12px", color: "var(--text-muted)" }}>
            {hasSelectedSources
              ? `${selectedIds.length} source${selectedIds.length === 1 ? "" : "s"} selected`
              : "No sources selected — answering from general knowledge"}
          </span>

          <div style={{ flex: 1 }} />

          {/* 👇 NEW CHAT BUTTON ADDED HERE 👇 */}
          {sessionId && (
            <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
              <span style={{
                fontSize: "10px", color: "var(--text-muted)", fontFamily: "'JetBrains Mono', monospace",
                padding: "2px 8px", borderRadius: "4px",
                backgroundColor: "var(--surface-container-low)",
                border: "1px solid var(--border)",
              }}>
                Session: {sessionId.slice(0, 8)}...
              </span>

              {onNewChat && (
                <button
                  onClick={onNewChat}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "4px",
                    padding: "3px 10px",
                    borderRadius: "6px",
                    backgroundColor: "rgba(124, 92, 252, 0.1)",
                    border: "1px solid rgba(124, 92, 252, 0.3)",
                    color: "#A78BFA",
                    fontSize: "11px",
                    fontWeight: 600,
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                  onMouseEnter={(e) => {
                    (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(124, 92, 252, 0.2)";
                  }}
                  onMouseLeave={(e) => {
                    (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(124, 92, 252, 0.1)";
                  }}
                >
                  <Plus size={12} />
                  New Chat
                </button>
              )}
            </div>
          )}

          <div style={{
            width: "6px", height: "6px", borderRadius: "50%",
            backgroundColor: isStreaming ? "var(--primary)" : "var(--secondary)",
            animation: isStreaming ? "pulse 1.5s ease-in-out infinite" : "none",
            boxShadow: isStreaming
              ? "0 0 8px var(--primary)"
              : "0 0 8px var(--secondary)",
          }} />
        </div>
      </div>

      {/* Messages area */}
      <div style={{
        flex: 1,
        overflowY: "auto",
        padding: "20px",
        display: "flex",
        flexDirection: "column",
        gap: "16px",
      }}>
        {messages.length === 0 && !isStreaming && (
          <EmptyState activeMode={activeMode} hasSources={hasSelectedSources} />
        )}

        {messages.map((msg, idx) => {
          // While waiting for the first token, the empty assistant placeholder
          // is represented by the single "thinking" indicator below — don't
          // render the bubble too (that produced the double-loading look).
          if (waitingForFirstToken && idx === messages.length - 1 && msg.role === "assistant") {
            return null;
          }
          return (
            <MessageBubble
              key={msg.id}
              message={msg}
              onCitationClick={onCitationClick}
            />
          );
        })}

        {waitingForFirstToken && (
          <div style={{
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: "12px",
            padding: "4px 0",
            animation: "fadeIn 0.25s ease-out",
            maxWidth: "85%",
            alignSelf: "flex-start",
          }}>
            <div style={{
              width: "32px", height: "32px", borderRadius: "10px", flexShrink: 0,
              background: "linear-gradient(135deg, #7C5CFC, #14B8A6)",
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: "13px", color: "white", fontWeight: 700,
              boxShadow: "0 4px 12px rgba(124, 92, 252, 0.4)",
            }}>
              <Sparkles size={15} />
            </div>
            <div style={{
              display: "flex", alignItems: "center", gap: "8px",
              backgroundColor: "rgba(124, 92, 252, 0.1)",
              borderRadius: "18px 18px 18px 4px",
              padding: "10px 16px",
              color: "var(--text-muted)",
              fontSize: "13px"
            }}>
              <span style={{ display: "inline-flex", gap: "4px" }}>
                <span style={{
                  display: "inline-block",
                  width: "6px", height: "6px", borderRadius: "50%",
                  backgroundColor: "#7C5CFC",
                  animation: "pulse 1s ease-in-out infinite",
                }} />
                <span style={{
                  display: "inline-block",
                  width: "6px", height: "6px", borderRadius: "50%",
                  backgroundColor: "#7C5CFC",
                  animation: "pulse 1s ease-in-out infinite 0.2s",
                }} />
                <span style={{
                  display: "inline-block",
                  width: "6px", height: "6px", borderRadius: "50%",
                  backgroundColor: "#7C5CFC",
                  animation: "pulse 1s ease-in-out infinite 0.4s",
                }} />
              </span>
              <span>Synapse AI is thinking...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input area */}
      <div style={{
        flexShrink: 0, padding: "16px 20px 20px",
        borderTop: "1px solid var(--border)",
        backgroundColor: "var(--surface-container-lowest)",
      }}>
        <div style={{
          display: "flex", flexDirection: "column", gap: "8px",
          padding: "12px 14px",
          borderRadius: "16px",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface-container-low)",
          boxShadow: "0 8px 32px rgba(0,0,0,0.12)",
        }}>
          {/* Textarea */}
          <textarea
            ref={inputRef}
            value={input}
            onChange={handleInputChange}
            onKeyDown={handleKeyDown}
            placeholder={
              hasSelectedSources
                ? "Ask about your sources..."
                : "Ask anything — upload sources to get grounded answers..."
            }
            rows={1}
            disabled={isStreaming}
            style={{
              resize: "none", border: "none", outline: "none",
              backgroundColor: "transparent", color: "var(--text)",
              fontSize: "14px", lineHeight: "1.6",
              fontFamily: "inherit", minHeight: "56px", maxHeight: "140px",
              padding: "0 8px",
            }}
          />

          {/* Controls row */}
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            padding: "0 2px",
          }}>
            {/* ── Mode Selector ── */}
            <div style={{ position: "relative" }}>
              <select
                value={activeMode.slug}
                onChange={(e) => onModeChange?.(e.target.value)}
                disabled={isStreaming}
                style={{
                  appearance: "none",
                  WebkitAppearance: "none",
                  MozAppearance: "none",
                  padding: "6px 28px 6px 12px",
                  borderRadius: "8px",
                  backgroundColor: `${activeMode.color}15`,
                  border: `1px solid ${activeMode.color}40`,
                  color: activeMode.color,
                  fontSize: "12px",
                  fontWeight: 600,
                  cursor: isStreaming ? "not-allowed" : "pointer",
                  outline: "none",
                  fontFamily: "inherit",
                }}
              >
                {modes.map((m) => (
                  <option
                    key={m.slug}
                    value={m.slug}
                    style={{ background: "#14161C", color: "#E2E8F0" }}
                  >
                    {m.name}
                  </option>
                ))}
              </select>

              {/* Custom dropdown arrow */}
              <div
                style={{
                  position: "absolute",
                  right: "10px",
                  top: "50%",
                  transform: "translateY(-50%)",
                  pointerEvents: "none",
                  color: activeMode.color,
                  fontSize: "10px",
                }}
              >
                ▼
              </div>
            </div>

            {/* Selected sources badge */}
            {hasSelectedSources && (
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "5px",
                  padding: "5px 10px",
                  borderRadius: "6px",
                  backgroundColor: "rgba(0, 212, 200, 0.10)",
                  border: "1px solid rgba(0, 212, 200, 0.25)",
                  color: "var(--secondary)",
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: "11px",
                }}
              >
                {selectedIds.length} source{selectedIds.length === 1 ? "" : "s"} selected
              </span>
            )}

            <div style={{ flex: 1 }} />

            {/* Send button */}
            <button
              onClick={handleSend}
              disabled={!canSend}
              title="Send message"
              style={{
                width: "36px",
                height: "36px",
                borderRadius: "9999px",
                border: "none",
                cursor: canSend ? "pointer" : "not-allowed",
                background: canSend
                  ? "linear-gradient(135deg, #7C5CFC, #947dff)"
                  : "var(--surface-container-high)",
                color: canSend ? "white" : "var(--text-muted)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                flexShrink: 0,
                transition: "all 0.2s ease",
                boxShadow: canSend ? "0 4px 16px rgba(124, 92, 252, 0.45)" : "none",
              }}
              onMouseEnter={(e) => {
                if (canSend) {
                  (e.currentTarget as HTMLElement).style.transform = "scale(1.06)";
                }
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.transform = "scale(1)";
              }}
            >
              {isStreaming ? (
                <Loader2 size={16} style={{ animation: "spin 1s linear infinite" }} />
              ) : (
                <ArrowUp size={16} />
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Sub-components ────────────────────────────────────────────────────────────

function EmptyState({ activeMode, hasSources }: { activeMode: ModeOption; hasSources: boolean }) {
  const Icon = activeMode.icon;
  return (
    <div style={{
      display: "flex", flexDirection: "column", alignItems: "center",
      justifyContent: "center", height: "100%", textAlign: "center",
      padding: "40px 20px", animation: "fadeIn 0.4s ease-out",
    }}>
      <div style={{ position: "relative", marginBottom: "24px" }}>
        <div style={{
          width: "50px", height: "50px", borderRadius: "20px",
          background: `linear-gradient(135deg, ${activeMode.color} 0%, ${activeMode.color}99 100%)`,
          display: "flex", alignItems: "center", justifyContent: "center",
          boxShadow: `0 20px 60px ${activeMode.color}40`,
        }}>
          <Icon style={{ width: 28, height: 28, color: "white" }} />
        </div>
        <div style={{
          position: "absolute", top: "-8px", right: "-8px",
          width: "28px", height: "28px", borderRadius: "50%",
          background: "linear-gradient(135deg, #14B8A6, #0D9488)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <Sparkles size={14} color="white" />
        </div>
      </div>

      <h3 style={{
        fontSize: "20px", fontWeight: 700, color: "var(--text)", margin: "0 0 8px",
        fontFamily: "'Space Grotesk', sans-serif",
      }}>
        {activeMode.name}
      </h3>
      {activeMode.description && (
        <p style={{ fontSize: "12px", color: "var(--text-muted)", margin: "0 0 12px" }}>
          {activeMode.description}
        </p>
      )}
      <p style={{ fontSize: "14px", color: "var(--text-muted)", maxWidth: "340px", lineHeight: 1.6, margin: 0 }}>
        {hasSources
          ? "Select sources from the left panel, then ask questions. Every answer will be grounded in your documents with citations."
          : "Ask anything — the AI will answer from its own knowledge. Upload sources on the left and answers become grounded in your documents with citations."}
      </p>
    </div>
  );
}


// ── MessageBubble ─────────────────────────────────────────────────────────────

function MessageBubble({
  message,
  onCitationClick,
}: {
  message: ChatMessage;
  onCitationClick?: (citation: Citation) => void;
}) {
  const isUser = message.role === "user";
  const clock = formatClock(message.createdAt);
  const [copied, setCopied] = useState(false);

  const handleCopyMessage = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy message", err);
    }
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: isUser ? "row-reverse" : "row",
        gap: "12px",
        padding: "4px 0",
        animation: "fadeIn 0.25s ease-out",
        maxWidth: "85%",
        alignSelf: isUser ? "flex-end" : "flex-start",
      }}
    >
      {/* Avatar */}
      <div
        style={{
          width: "32px",
          height: "32px",
          borderRadius: "10px",
          flexShrink: 0,
          background: isUser
            ? "linear-gradient(135deg, #3B82F6, #2563EB)"
            : "linear-gradient(135deg, #7C5CFC, #14B8A6)",
          display: isUser ? 'none' : 'flex',
          alignItems: "center",
          justifyContent: "center",
          fontSize: "13px",
          color: "white",
          fontWeight: 700,
          boxShadow: isUser
            ? "0 4px 12px rgba(59, 130, 246, 0.4)"
            : "0 4px 12px rgba(124, 92, 252, 0.4)",
        }}
      >
        <Sparkles size={15} />
      </div>

      {/* Content */}
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: "flex",
          flexDirection: "column",
          alignItems: isUser ? "flex-end" : "flex-start",
          textAlign: isUser ? "right" : "left",
        }}
      >
                {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            fontSize: "11px",
            fontWeight: 600,
            color: "var(--text-muted)",
            marginBottom: "6px",
            textTransform: "uppercase",
            letterSpacing: "0.5px",
          }}
        >
          <span>{isUser ? "You" : "Synapse AI"}</span>
          
          {/* 🔥 ADD THIS BADGE BLOCK */}
          {!isUser && message.provider && (
            <span style={{
              fontSize: "9px",
              padding: "2px 6px",
              borderRadius: "4px",
              backgroundColor: "rgba(124, 92, 252, 0.15)",
              color: "#A78BFA",
              border: "1px solid rgba(124, 92, 252, 0.3)",
              textTransform: "lowercase",
            }}>
              {message.provider}{message.model ? ` - ${message.model}` : ""}
            </span>
          )}
          
          {clock && (
            <span style={{ fontFamily: "'JetBrains Mono', monospace", fontWeight: 400, textTransform: "none", letterSpacing: "0" }}>
              {clock}
            </span>
          )}
        </div>

        {/* Bubble */}
        <div
          className={isUser ? "" : "chat-content"}
          style={{
            fontSize: "13.5px",
            lineHeight: 1.75,
            color: "var(--text)",
            maxWidth: "100%",
            backgroundColor: isUser
              ? "rgba(124, 92, 252, 0.14)"
              : "var(--surface-container-low)",
            border: isUser
              ? "1px solid rgba(124, 92, 252, 0.32)"
              : "1px solid var(--border)",
            borderRadius: "12px",
            borderBottomRightRadius: isUser ? "4px" : "12px",
            borderBottomLeftRadius: isUser ? "12px" : "4px",
            padding: "12px 16px",
            wordBreak: "break-word",
            position: "relative",
          }}
        >
          {isUser ? (
            message.content
          ) : (
            <ReactMarkdown
              remarkPlugins={[remarkGfm]}
              components={{
                // ── Images: authenticated storage objects and external images ──
                img: (props) => (
                  <AuthenticatedImage
                    src={typeof props.src === "string" ? props.src : undefined}
                    alt={props.alt}
                  />
                ),

                // ── Pre: unwrap to avoid double <pre> nesting with CodeBlock ──
                pre: ({ children }: any) => <>{children}</>,

                // ── Code (clean inline badge vs full ChatGPT-style CodeBlock) ──
                code: ({ className, children, ...props }: any) => {
                  const codeText = String(children).replace(/\n$/, "");
                  const hasLanguage = Boolean(className && className.startsWith("language-"));
                  const isMultiLine = codeText.includes("\n");
                  const isInline = !hasLanguage && !isMultiLine;

                  if (isInline) {
                    return (
                      <code
                        style={{
                          background: "rgba(124, 92, 252, 0.12)",
                          color: "#A5F3FC",
                          padding: "2px 6px",
                          margin: "0 2px",
                          borderRadius: "4px",
                          fontSize: "0.85em",
                          fontFamily: "'JetBrains Mono', 'Fira Code', monospace",
                          border: "1px solid rgba(124, 92, 252, 0.22)",
                          display: "inline",
                          verticalAlign: "baseline",
                          wordBreak: "break-word",
                          whiteSpace: "normal",
                        }}
                        {...props}
                      >
                        {children}
                      </code>
                    );
                  }

                  // Multi-line or explicit language code block with copy header
                  return (
                    <CodeBlock code={codeText} className={className} {...props} />
                  );
                },

                // Headings
                h1: ({ children }) => (
                  <h1 style={{ fontSize: "1.35em", fontWeight: 700, margin: "1.2em 0 0.5em", color: "#F8FAFC" }}>
                    {children}
                  </h1>
                ),
                h2: ({ children }) => (
                  <h2 style={{ fontSize: "1.18em", fontWeight: 700, margin: "1.1em 0 0.4em", color: "#F8FAFC" }}>
                    {children}
                  </h2>
                ),
                h3: ({ children }) => (
                  <h3 style={{ fontSize: "1.05em", fontWeight: 600, margin: "0.9em 0 0.35em", color: "#E2E8F0" }}>
                    {children}
                  </h3>
                ),

                p: ({ children }) => <p style={{ margin: "0.65em 0", lineHeight: 1.75 }}>{children}</p>,

                ul: ({ children }) => (
                  <ul style={{ paddingLeft: "1.4em", margin: "0.65em 0", listStyleType: "disc" }}>
                    {children}
                  </ul>
                ),
                ol: ({ children }) => (
                  <ol style={{ paddingLeft: "1.4em", margin: "0.65em 0", listStyleType: "decimal" }}>
                    {children}
                  </ol>
                ),
                li: ({ children }) => <li style={{ marginBottom: "0.35em", lineHeight: 1.65 }}>{children}</li>,

                strong: ({ children }) => (
                  <strong style={{ fontWeight: 600, color: "#F8FAFC" }}>{children}</strong>
                ),

                table: ({ children }) => (
                  <div style={{ overflowX: "auto", margin: "14px 0" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12.5px" }}>
                      {children}
                    </table>
                  </div>
                ),
                th: ({ children }) => (
                  <th
                    style={{
                      border: "1px solid rgba(255,255,255,0.1)",
                      padding: "8px 12px",
                      background: "rgba(255,255,255,0.06)",
                      textAlign: "left",
                      fontWeight: 600,
                      color: "#F8FAFC",
                    }}
                  >
                    {children}
                  </th>
                ),
                td: ({ children }) => (
                  <td style={{ border: "1px solid rgba(255,255,255,0.08)", padding: "8px 12px" }}>
                    {children}
                  </td>
                ),

                blockquote: ({ children }) => (
                  <blockquote
                    style={{
                      borderLeft: "3px solid #7C5CFC",
                      paddingLeft: "14px",
                      margin: "12px 0",
                      color: "var(--text-muted)",
                      fontStyle: "italic",
                    }}
                  >
                    {children}
                  </blockquote>
                ),
              }}
            >
              {message.content}
            </ReactMarkdown>
          )}
        </div>

        {/* Actions row (only for AI messages) */}
        {!isUser && (
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "6px",
              marginTop: "8px",
            }}
          >
            {/* Copy whole message */}
            <button
              onClick={handleCopyMessage}
              title="Copy message"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                padding: "4px 10px",
                borderRadius: "6px",
                fontSize: "11px",
                color: "var(--text-muted)",
                backgroundColor: "transparent",
                border: "1px solid transparent",
                cursor: "pointer",
                transition: "all 0.15s ease",
              }}
              onMouseEnter={(e) => {
                (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255,255,255,0.06)";
                (e.currentTarget as HTMLElement).style.borderColor = "rgba(255,255,255,0.1)";
              }}
              onMouseLeave={(e) => {
                (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
                (e.currentTarget as HTMLElement).style.borderColor = "transparent";
              }}
            >
              {copied ? (
                <>
                  <Check size={13} color="#10B981" />
                  <span style={{ color: "#10B981" }}>Copied</span>
                </>
              ) : (
                <>
                  <Copy size={13} />
                  <span></span>
                </>
              )}
            </button>
          </div>
        )}

        {/* Citation chips */}
        {!isUser && message.citations && message.citations.length > 0 && (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "6px",
              marginTop: "10px",
              paddingTop: "8px",
              justifyContent: "flex-start",
              width: "100%",
            }}
          >
            {message.citations.map((cit) => (
              <button
                key={cit.citation_index}
                className="citation-chip"
                onClick={() => onCitationClick?.(cit)}
                title={cit.excerpt?.slice(0, 250)}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "5px 10px",
                  borderRadius: "8px",
                  fontSize: "10px",
                  fontWeight: 500,
                  color: "var(--secondary)",
                  backgroundColor: "rgba(0, 212, 200, 0.10)",
                  border: "1px solid rgba(0, 212, 200, 0.25)",
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(0, 212, 200, 0.18)";
                  (e.currentTarget as HTMLElement).style.borderColor = "rgba(0, 212, 200, 0.4)";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(0, 212, 200, 0.10)";
                  (e.currentTarget as HTMLElement).style.borderColor = "rgba(0, 212, 200, 0.25)";
                }}
              >
                <span style={{ fontFamily: "'JetBrains Mono', monospace" }}>
                  [{cit.citation_index}]
                </span>
                <span style={{ color: "var(--text)" }}>{cit.source_name}</span>
                {cit.page_number && (
                  <span
                    style={{
                      fontSize: "9px",
                      color: "#7C5CFC",
                      padding: "0 4px",
                      borderRadius: "4px",
                      backgroundColor: "rgba(124, 92, 252, 0.2)",
                    }}
                  >
                    p.{cit.page_number}
                  </span>
                )}
                {cit.section_title && (
                  <span
                    style={{
                      fontSize: "9px",
                      color: "var(--text-muted)",
                      padding: "0 4px",
                      borderRadius: "4px",
                      backgroundColor: "var(--surface-container-high)",
                    }}
                  >
                    {cit.section_title}
                  </span>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ── CodeBlock with copy button ────────────────────────────────────────────────

function CodeBlock({ code, className, ...props }: { code: string; className?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error("Failed to copy code", err);
    }
  };

  // Extract language from className (e.g. "language-python", "language-html")
  const language = className?.replace("language-", "") || "";

  return (
    <div
      style={{
        position: "relative",
        margin: "16px 0",
        borderRadius: "10px",
        overflow: "hidden",
        border: "1px solid rgba(255, 255, 255, 0.08)",
        backgroundColor: "#0d1117",
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.35)",
      }}
    >
      {/* Header bar with language + copy (ChatGPT-style) */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "7px 14px",
          background: "#161b22",
          borderBottom: "1px solid rgba(255, 255, 255, 0.07)",
        }}
      >
        <span
          style={{
            fontSize: "11.5px",
            color: "#94A3B8",
            fontFamily: "'JetBrains Mono', monospace",
            fontWeight: 500,
            textTransform: "lowercase",
            letterSpacing: "0.02em",
          }}
        >
          {language || "code"}
        </span>

        <button
          onClick={handleCopy}
          title="Copy code"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "5px",
            padding: "3px 8px",
            borderRadius: "5px",
            fontSize: "11.5px",
            fontWeight: 500,
            color: copied ? "#10B981" : "#94A3B8",
            backgroundColor: copied ? "rgba(16, 185, 129, 0.12)" : "transparent",
            border: "none",
            cursor: "pointer",
            transition: "all 0.15s ease",
          }}
          onMouseEnter={(e) => {
            if (!copied) {
              (e.currentTarget as HTMLElement).style.backgroundColor = "rgba(255,255,255,0.06)";
              (e.currentTarget as HTMLElement).style.color = "#E2E8F0";
            }
          }}
          onMouseLeave={(e) => {
            if (!copied) {
              (e.currentTarget as HTMLElement).style.backgroundColor = "transparent";
              (e.currentTarget as HTMLElement).style.color = "#94A3B8";
            }
          }}
        >
          {copied ? (
            <>
              <Check size={12} color="#10B981" />
              <span>Copied!</span>
            </>
          ) : (
            <>
              <Copy size={12} />
              <span>Copy code</span>
            </>
          )}
        </button>
      </div>

      {/* Code content */}
      <pre
        style={{
          background: "#0d1117",
          padding: "14px 16px",
          overflowX: "auto",
          margin: 0,
          fontSize: "12.5px",
          lineHeight: 1.6,
        }}
      >
        <code
          style={{
            fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
            color: "#E2E8F0",
          }}
          className={className}
          {...props}
        >
          {code}
        </code>
      </pre>
    </div>
  );
}
