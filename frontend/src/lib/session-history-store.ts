/**
 * Session history store — bridges the Research Hub page (which owns chat
 * session data + actions) and the layout Sidebar (which renders the
 * "Chat History" section below the Knowledge Base item).
 *
 * Module-level external store, same pattern as mode-store.ts: the Research
 * Hub page publishes its state and registers the real actions; the Sidebar
 * reads state via useSessionHistory() and calls selectSession() /
 * startNewChat() / deleteSessionById().
 */
"use client";

import { useSyncExternalStore } from "react";

export interface SessionHistoryItem {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface SessionHistoryState {
  projectId: string | null;
  sessions: SessionHistoryItem[];
  activeSessionId: string | null;
  loading: boolean;
  isStreaming: boolean;
}

interface SessionActions {
  onSelectSession: (id: string) => void;
  onNewChat: () => void;
  onDeleteSession: (id: string) => void;
}

const EMPTY_STATE: SessionHistoryState = {
  projectId: null,
  sessions: [],
  activeSessionId: null,
  loading: false,
  isStreaming: false,
};

let state: SessionHistoryState = EMPTY_STATE;
let actions: SessionActions | null = null;
const listeners = new Set<() => void>();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function emit() {
  listeners.forEach((fn) => fn());
}

/** The Research Hub page pushes its current state here (on every change). */
export function publishSessionHistory(next: Partial<SessionHistoryState> & { projectId: string }) {
  state = { ...state, ...next };
  emit();
}

/** Called when the Research Hub page unmounts — hides the sidebar section. */
export function clearSessionHistory() {
  state = { ...EMPTY_STATE, sessions: [] };
  actions = null;
  emit();
}

/** The Research Hub page registers the real session actions on mount. */
export function registerSessionActions(next: SessionActions) {
  actions = next;
  return () => {
    if (actions === next) actions = null;
  };
}

// ── Called by the Sidebar ─────────────────────────────────────────────────────

export function selectSession(id: string) {
  actions?.onSelectSession(id);
}

export function startNewChat() {
  actions?.onNewChat();
}

export function deleteSessionById(id: string) {
  actions?.onDeleteSession(id);
}

export function useSessionHistory(): SessionHistoryState {
  return useSyncExternalStore(subscribe, () => state, () => EMPTY_STATE);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

export function formatRelativeTime(iso?: string): string {
  if (!iso) return "";
  try {
    const date = new Date(iso);
    const diffMs = Date.now() - date.getTime();
    const mins = Math.floor(diffMs / 60_000);
    if (mins < 1) return "Just now";
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days === 1) return "Yesterday";
    if (days < 7) return `${days}d ago`;
    return date.toLocaleDateString([], { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}
