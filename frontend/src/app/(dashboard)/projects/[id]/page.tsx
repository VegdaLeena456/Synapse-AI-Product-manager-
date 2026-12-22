"use client";

/**
 * Research Hub — the main project workspace.
 * 3-column layout: Sources | Chat | Studio Tools
 *
 * Fully integrated with real FastAPI backend & PostgreSQL:
 *   - Real project metadata from /projects/{id}
 *   - Real sources list & polling from /projects/{id}/sources
 *   - Real file uploads, URL scrapers, and text additions
 *   - Live SSE streaming chat from /projects/{id}/chat/stream
 *   - Studio artifact generation from /projects/{id}/studio
 *   - Persistent chat history across reloads
 */

import { useEffect, useState, useCallback, use } from "react";

import { SourcesPanel } from "@/components/research/sources-panel";
import { ChatPanel } from "@/components/research/chat-panel";
import { StudioPanel } from "@/components/research/studio-panel";
import { projectsAPI, sourcesAPI, sessionsAPI, streamChat, studioAPI, modesAPI } from "@/lib/api";
import {
  publishSessionHistory,
  clearSessionHistory,
  registerSessionActions,
  SessionHistoryItem,
} from "@/lib/session-history-store";
import { useMode, modeIcon, UiMode, setMode } from "@/lib/mode-store";
import { useAuth } from "@clerk/nextjs";

// ── Types ─────────────────────────────────────────────────────────────────────

interface Source {
  id: string;
  name: string;
  type: string;
  status: string;
  chunk_count: number;
  error_message?: string;
}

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
  provider?: string;
  model?: string;
  isStreaming?: boolean;
  createdAt?: string;
}

export default function ResearchHubPage({ params }: { params: Promise<{ id: string }> }) {
  const { id: projectId } = use(params);
  const { getToken } = useAuth();

  // Project state
  const [project, setProject] = useState<{ id: string; name: string; description?: string; color?: string } | null>(null);

  // Source state
  const [sources, setSources] = useState<Source[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [sourcesLoading, setSourcesLoading] = useState(true);

  // Real modes from GET /modes (icon strings mapped to components)
  const [modes, setModes] = useState<UiMode[]>([]);

  // Chat state
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  // Chat history sidebar state
  const [sessions, setSessions] = useState<SessionHistoryItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const currentMode = useMode();
  const [errorNotification, setErrorNotification] = useState<string | null>(null);

  // ── Load Real Project & Sources from Backend ─────────────────────────────────

  const loadData = useCallback(async () => {
    try {
      setSourcesLoading(true);
      const [projRes, sourcesRes, modesRes] = await Promise.allSettled([
        projectsAPI.get(projectId),
        sourcesAPI.list(projectId),
        modesAPI.list(),
      ]);

      if (projRes.status === "fulfilled") {
        setProject(projRes.value);
      }
      if (sourcesRes.status === "fulfilled") {
        const list = sourcesRes.value || [];
        setSources(list);

        // 🔥 Check localStorage for the selection made in the Knowledge Base
        const savedSelection = localStorage.getItem(`kb_selected_${projectId}`);

        if (savedSelection) {
          try {
            const parsedIds = JSON.parse(savedSelection);
            // Only keep IDs that are still "ready" and exist in the current list
            const validIds = list
              .filter((s: Source) => s.status === "ready" && parsedIds.includes(s.id))
              .map((s: Source) => s.id);
            setSelectedIds(new Set(validIds));
          } catch (e) {
            // Fallback if JSON is corrupted
            setSelectedIds(new Set(list.filter((s: Source) => s.status === "ready").map((s: Source) => s.id)));
          }
        } else {
          // Default: select all ready sources if nothing is saved
          setSelectedIds(new Set(list.filter((s: Source) => s.status === "ready").map((s: Source) => s.id)));
        }
      }
      if (modesRes.status === "fulfilled" && Array.isArray(modesRes.value)) {
        setModes(modesRes.value.map((m: any) => ({
          slug: m.slug,
          name: m.name,
          icon: modeIcon(m.icon),
          color: m.color,
          description: m.description,
        })));
      }
    } catch (err) {
      console.error("Failed to load project data:", err);
    } finally {
      setSourcesLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ── Chat Session History (sidebar) ───────────────────────────────────────────

  const loadSessions = useCallback(async () => {
    try {
      setSessionsLoading(true);
      const list = await sessionsAPI.list(projectId);
      setSessions(Array.isArray(list) ? list : []);
    } catch (err) {
      console.error("Failed to load chat sessions:", err);
    } finally {
      setSessionsLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  /**
   * Fetch one session's full message history from the backend and load
   * it into the chat. Shared by the reload-restore effect and the
   * history sidebar. Returns false if the session no longer exists.
   */
  const loadSessionMessages = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const session = await sessionsAPI.get(projectId, id);
        const rawMessages = session?.messages || [];
        const formattedMessages: ChatMessage[] = rawMessages
          .filter((msg: any) => msg.role === "user" || msg.role === "assistant")
          .map((msg: any) => ({
            id: msg.id,
            role: msg.role,
            content: msg.content,
            citations: msg.citations || [],
            provider: msg.provider ?? undefined,
            model: msg.model ?? undefined,
            createdAt: msg.created_at,
          }));
        setMessages(formattedMessages);
        setSessionId(id);
        localStorage.setItem(`chat_session_${projectId}`, id);
        return true;
      } catch (err: any) {
        if (err?.status === 404) {
          console.warn("Session not found in DB (or wrong user), clearing storage.");
          localStorage.removeItem(`chat_session_${projectId}`);
          setSessionId(null);
          setSessions((prev) => prev.filter((s) => s.id !== id));
        } else {
          console.error("Failed to load chat history:", err);
        }
        return false;
      }
    },
    [projectId]
  );

  // ── Restore Previous Chat Session on Load ────────────────────────────────────
  useEffect(() => {
    const savedSessionId = localStorage.getItem(`chat_session_${projectId}`);
    if (savedSessionId) {
      loadSessionMessages(savedSessionId);
    }
  }, [projectId, loadSessionMessages]);

  // ── Start a New Chat ─────────────────────────────────────────────────────────
  const handleNewChat = useCallback(() => {
    setMessages([]);
    setSessionId(null);
    localStorage.removeItem(`chat_session_${projectId}`);
  }, [projectId]);

  // ── Switch to a Previous Chat Session (from history section) ─────────────────
  const handleSelectSession = useCallback(
    (id: string) => {
      if (id === sessionId || isStreaming) return;
      loadSessionMessages(id);
    },
    [sessionId, isStreaming, loadSessionMessages]
  );

  // ── Delete a Chat Session (from history section) ─────────────────────────────
  const handleDeleteSession = useCallback(
    async (id: string) => {
      try {
        await sessionsAPI.delete(projectId, id);
      } catch (err: any) {
        // 404 = already gone, treat as success like handleDeleteSource
        if (err?.status !== 404) {
          console.error("Delete session failed:", err);
          setErrorNotification(err?.message || "Delete chat failed");
          return;
        }
      }
      setSessions((prev) => prev.filter((s) => s.id !== id));
      // If the user deleted the session they're currently in, reset to a fresh chat
      if (id === sessionId) {
        setMessages([]);
        setSessionId(null);
        localStorage.removeItem(`chat_session_${projectId}`);
      }
    },
    [projectId, sessionId]
  );

  // ── Publish session history to the app Sidebar store ─────────────────────────
  useEffect(() => {
    publishSessionHistory({
      projectId,
      sessions,
      activeSessionId: sessionId,
      loading: sessionsLoading,
      isStreaming,
    });
  }, [projectId, sessions, sessionsLoading, sessionId, isStreaming]);

  // Register the real handlers the Sidebar's Chat History section calls
  useEffect(() => {
    return registerSessionActions({
      onSelectSession: handleSelectSession,
      onNewChat: handleNewChat,
      onDeleteSession: handleDeleteSession,
    });
  }, [handleSelectSession, handleNewChat, handleDeleteSession]);

  // Leaving the Research Hub hides the Sidebar's history section
  useEffect(() => {
    return () => {
      clearSessionHistory();
    };
  }, []);

  // ── Source handlers (Real Backend Operations) ──────────────────────────────────

  const handleToggleSource = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const handleSelectAll = useCallback(() => {
    setSelectedIds(new Set(sources.filter((s) => s.status === "ready").map((s) => s.id)));
  }, [sources]);

  const handleDeselectAll = useCallback(() => setSelectedIds(new Set()), []);

  // Poll source until processed
  const pollSourceStatus = useCallback(
    (sourceId: string) => {
      const interval = setInterval(async () => {
        try {
          const fresh = await sourcesAPI.get(projectId, sourceId);
          setSources((prev) => prev.map((s) => (s.id === fresh.id ? fresh : s)));
          if (fresh.status === "ready" || fresh.status === "failed") {
            clearInterval(interval);
            if (fresh.status === "ready") {
              setSelectedIds((prev) => new Set([...prev, fresh.id]));
            }
          }
        } catch {
          clearInterval(interval);
        }
      }, 2000);
    },
    [projectId]
  );

  const handleUploadFile = useCallback(
    async (file: File) => {
      try {
        setErrorNotification(null);
        const newSource = await sourcesAPI.uploadFile(projectId, file);
        setSources((prev) => [newSource, ...prev]);
        pollSourceStatus(newSource.id);
      } catch (err: any) {
        setErrorNotification(err.message || "File upload failed");
        console.error("File upload failed:", err);
      }
    },
    [projectId, pollSourceStatus]
  );

  const handleAddUrl = useCallback(
    async (url: string) => {
      try {
        setErrorNotification(null);
        const newSource = await sourcesAPI.addUrl(projectId, url);
        setSources((prev) => [newSource, ...prev]);
        pollSourceStatus(newSource.id);
      } catch (err: any) {
        setErrorNotification(err.message || "URL ingestion failed");
        console.error("URL ingestion failed:", err);
      }
    },
    [projectId, pollSourceStatus]
  );

  const handleAddText = useCallback(
    async (name: string, content: string) => {
      try {
        setErrorNotification(null);
        const newSource = await sourcesAPI.addText(projectId, name, content);
        setSources((prev) => [newSource, ...prev]);
        pollSourceStatus(newSource.id);
      } catch (err: any) {
        setErrorNotification(err.message || "Note creation failed");
        console.error("Text note creation failed:", err);
      }
    },
    [projectId, pollSourceStatus]
  );

  const handleDeleteSource = useCallback(
    async (id: string) => {
      try {
        setErrorNotification(null);
        await sourcesAPI.delete(projectId, id);
      } catch (err: any) {
        // If source not found (404), treat as success - it's already gone from server
        if (err.status === 404 || err.message?.includes("not found") || err.message?.includes("Source not found")) {
          console.log("Source already deleted on server, removing from UI");
        } else {
          setErrorNotification(err.message || "Delete source failed");
          console.error("Delete source failed:", err);
          return; // Don't remove from UI on other errors
        }
      }
      // Always remove from local state (either API succeeded or source already gone)
      setSources((prev) => prev.filter((s) => s.id !== id));
      setSelectedIds((prev) => {
        const n = new Set(prev);
        n.delete(id);
        return n;
      });
    },
    [projectId]
  );

  const handleReprocess = useCallback(
    async (id: string) => {
      try {
        setErrorNotification(null);
        setSources((prev) =>
          prev.map((s) => (s.id === id ? { ...s, status: "processing", error_message: undefined } : s))
        );
        await sourcesAPI.reprocess(projectId, id);
        pollSourceStatus(id);
      } catch (err: any) {
        setErrorNotification(err.message || "Reprocess failed");
        console.error("Reprocess failed:", err);
      }
    },
    [projectId, pollSourceStatus]
  );

  // ── Live Streaming Chat Handlers ──────────────────────────────────────────────

  const handleSend = useCallback(
    (message: string) => {
      const now = Date.now();
      const userMsg: ChatMessage = {
        id: `msg-${now}`,
        role: "user",
        content: message,
        citations: [],
        createdAt: new Date(now).toISOString(),
      };
      const assistantId = `msg-${now + 1}`;

      setMessages((prev) => [
        ...prev,
        userMsg,
        { id: assistantId, role: "assistant", content: "", citations: [], isStreaming: true, createdAt: new Date(now).toISOString() },
      ]);
      setIsStreaming(true);

      streamChat(projectId, message, Array.from(selectedIds), currentMode, sessionId, {
        onText: (text) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + text } : m))
          );
        },
        onCitations: (citations) => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, citations } : m))
          );
        },
        onMetadata: (meta) => {
          if (meta.session_id) {
            setSessionId(meta.session_id);
            localStorage.setItem(`chat_session_${projectId}`, meta.session_id);
          }
          
          // UPDATE THE MESSAGE WITH THE PROVIDER + MODEL NAME
          if (meta.provider || meta.model) {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, provider: meta.provider ?? m.provider, model: meta.model ?? m.model }
                  : m
              )
            );
          }
        },
        onError: (err) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: m.content || `⚠️ ${err}`, isStreaming: false }
                : m
            )
          );
          setIsStreaming(false);
        },
        onDone: () => {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantId ? { ...m, isStreaming: false } : m))
          );
          setIsStreaming(false);
          // 🔥 Refresh the history sidebar (ordering + message counts)
          loadSessions();
        },
      }).catch((err) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `⚠️ Connection failed: ${err.message}`, isStreaming: false }
              : m
          )
        );
        setIsStreaming(false);
      });
    },
    [projectId, selectedIds, currentMode, sessionId, loadSessions]
  );

  // ── Real Studio Artifact Generation ───────────────────────────────────────────

  const handleStudioGenerate = useCallback(
    async (tool: string, topic?: string): Promise<string> => {
      const res = await studioAPI.generate(projectId, tool, Array.from(selectedIds), topic);
      return res.content;
    },
    [projectId, selectedIds]
  );

  // ── Render ────────────────────────────────────────────────────────────────────

  const readySources = sources.filter((s) => s.status === "ready");
  const activeMode = modes.find((m) => m.slug === currentMode) ?? modes.find((m) => m.slug === "general") ?? {
    slug: "general",
    name: "General",
    icon: modeIcon("Brain"),
    color: "#7C3AED",
  };

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: "100%",
        backgroundColor: "var(--bg)",
        color: "var(--text)",
      }}
    >
      {/* Error banner */}
      {errorNotification && (
        <div
          style={{
            padding: "10px 24px",
            backgroundColor: "rgba(239, 68, 68, 0.12)",
            borderBottom: "1px solid rgba(239, 68, 68, 0.3)",
            color: "#FCA5A5",
            fontSize: "13px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexShrink: 0,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="12" y1="8" x2="12" y2="12" />
              <line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
            <span>{errorNotification}</span>
          </div>
          <button
            onClick={() => setErrorNotification(null)}
            style={{
              background: "none",
              border: "none",
              color: "#EF4444",
              cursor: "pointer",
              fontSize: "18px",
              padding: 0,
              lineHeight: 1,
            }}
          >
            ×
          </button>
        </div>
      )}

      {/* ── 3-COLUMN LAYOUT ─────────────────────────────────────────────────── */}
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        {/* Left: Sources Panel (280px) */}
        <div style={{ width: "280px", flexShrink: 0, overflow: "hidden", display: "none" }}>
          <SourcesPanel
            sources={sources}
            selectedIds={selectedIds}
            projectId={projectId}
            projectName={project?.name}
            onToggleSource={handleToggleSource}
            onSelectAll={handleSelectAll}
            onDeselectAll={handleDeselectAll}
            onUploadFile={handleUploadFile}
            onAddUrl={handleAddUrl}
            onAddText={handleAddText}
            onDeleteSource={handleDeleteSource}
            onReprocess={handleReprocess}
            onSourceAdded={(newSource) => {
              setSources((prev) => [newSource, ...prev]);
              pollSourceStatus(newSource.id);
            }}
            loading={sourcesLoading}
          />
        </div>

        {/* Center: Chat Panel (flex) */}
        <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
          <ChatPanel
            messages={messages}
            isStreaming={isStreaming}
            sessionId={sessionId}
            onSend={handleSend}
            activeMode={activeMode}
            modes={modes}
            onModeChange={setMode}
            selectedIds={Array.from(selectedIds)}
            onNewChat={handleNewChat} /* Pass the New Chat handler */
          />
        </div>

        {/* Right: Studio Tools Panel (300px) */}
        <div style={{ width: "300px", flexShrink: 0, overflow: "hidden" }}>
          <StudioPanel
            selectedSourceIds={Array.from(selectedIds)}
            onGenerate={handleStudioGenerate}
          />
        </div>
      </div>
    </div>
  );
}