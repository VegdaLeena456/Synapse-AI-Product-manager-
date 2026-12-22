/**
 * API client for Synapse AI backend.
 * Handles all fetch calls with proper error handling.
 */

// Relative by default: requests go to the Next.js dev server's own origin and
// are proxied to the backend via rewrites in next.config.ts. This way the
// frontend port never matters (same-origin → no CORS) and the backend port is
// declared in ONE place (BACKEND_URL in next.config.ts / .env.local).
// Set NEXT_PUBLIC_API_URL only to point straight at the backend instead
// (e.g. a staged/production backend domain).
const API_BASE = process.env.NEXT_PUBLIC_API_URL || "/api/v1";

interface APIResponse<T> {
  success?: boolean;
  data?: T;
  message?: string;
  error?: string;
}

class APIError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

let clerkTokenGetter: (() => Promise<string | null>) | null = null;

export function setClerkTokenGetter(fn: () => Promise<string | null>) {
  clerkTokenGetter = fn;
}

export async function getAuthToken(): Promise<string> {
  if (clerkTokenGetter) {
    try {
      const token = await clerkTokenGetter();
      if (token) return `Bearer ${token}`;
    } catch {
      // fallback
    }
  } 
  // Try Clerk global client in browser if available
  if (typeof window !== "undefined" && (window as any).Clerk?.session) {
    try {
      const token = await (window as any).Clerk.session.getToken();
      if (token) return `Bearer ${token}`;
    } catch {
      // fallback
    }
  }
  return process.env.NODE_ENV === "production" ? "" : "Bearer dev";
}

async function getAuthorizationHeaders(): Promise<Record<string, string>> {
  const authHeader = await getAuthToken();
  return authHeader ? { Authorization: authHeader } : {};
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const url = `${API_BASE}${path}`;
  const authHeaders = await getAuthorizationHeaders();
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...authHeaders,
      ...options.headers,
    },
  });

  if (!res.ok) {
    let errorMessage = "Request failed";
    try {
      const body = await res.json();
      if (typeof body === 'object' && body !== null) {
        errorMessage = body.detail || body.message || body.error || JSON.stringify(body);
      } else if (typeof body === 'string') {
        errorMessage = body;
      }
    } catch {
      errorMessage = res.statusText || "Request failed";
    }
    throw new APIError(errorMessage, res.status);
  }

  const json: APIResponse<T> = await res.json();
  return json.data as T;
}

export function isInternalStorageUrl(rawUrl: string): boolean {
  const value = rawUrl.trim();
  if (!value || value.startsWith("data:") || value.startsWith("blob:")) return false;
  if (value.startsWith("/api/v1/storage/") || value.startsWith("/storage/")) return true;
  if (value.startsWith(`${API_BASE}/storage/`)) return true;
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      return parsed.pathname.startsWith("/api/v1/storage/") || parsed.pathname.startsWith("/storage/");
    } catch {
      return false;
    }
  }
  return true;
}

export function resolveStorageUrl(rawUrl: string): string {
  const value = rawUrl.trim();
  if (!value) return value;
  if (value.startsWith("data:") || value.startsWith("blob:")) return value;
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value);
      if (parsed.pathname.startsWith("/api/v1/storage/") || parsed.pathname.startsWith("/storage/")) {
        const storagePath = parsed.pathname.replace(/^\/api\/v1/, "");
        return `${API_BASE}${storagePath}${parsed.search}`;
      }
    } catch {
      return value;
    }
    return value;
  }
  if (value.startsWith(`${API_BASE}/storage/`)) return value;
  const storagePath = value.startsWith("/api/v1/storage/")
    ? value.slice("/api/v1".length)
    : value.startsWith("/storage/")
      ? value
      : `/storage/${value.replace(/^\/+/, "")}`;
  return `${API_BASE}${storagePath}`;
}

export async function downloadStorageBlob(rawUrl: string): Promise<Blob> {
  if (!isInternalStorageUrl(rawUrl)) {
    throw new APIError("Not an internal storage URL", 400);
  }
  const authHeaders = await getAuthorizationHeaders();
  const res = await fetch(resolveStorageUrl(rawUrl), { headers: authHeaders });
  if (!res.ok) {
    throw new APIError("Failed to fetch stored object", res.status);
  }
  return await res.blob();
}

// ── Projects ──────────────────────────────────────────────────────────────────

export const projectsAPI = {
  list: () => request<any[]>("/projects"),
  get: (id: string) => request<any>(`/projects/${id}`),
  create: (data: any) => request<any>("/projects", { method: "POST", body: JSON.stringify(data) }),
  delete: (id: string) => request<void>(`/projects/${id}`, { method: "DELETE" }),
};

// ── Sources ───────────────────────────────────────────────────────────────────

export const sourcesAPI = {
  list: (projectId: string) => request<any[]>(`/projects/${projectId}/sources`),
  get: (projectId: string, sourceId: string) =>
    request<any>(`/projects/${projectId}/sources/${sourceId}`),
  uploadFile: async (projectId: string, file: File, name?: string) => {
    const formData = new FormData();
    formData.append("file", file);
    if (name) formData.append("name", name);
    const authHeaders = await getAuthorizationHeaders();
    const res = await fetch(`${API_BASE}/projects/${projectId}/sources/upload`, {
      method: "POST",
      headers: authHeaders,
      body: formData,
    });
    if (!res.ok) {
      let errorMessage = "Upload failed";
      try {
        const body = await res.json();
        // Handle various error response formats
        if (typeof body === 'object' && body !== null) {
          errorMessage = body.detail || body.message || body.error || JSON.stringify(body);
        } else if (typeof body === 'string') {
          errorMessage = body;
        }
      } catch {
        errorMessage = res.statusText || "Upload failed";
      }
      throw new APIError(errorMessage, res.status);
    }
    const json = await res.json();
    return json.data;
  },
  addUrl: (projectId: string, url: string, name?: string) =>
    request<any>(`/projects/${projectId}/sources/url`, {
      method: "POST",
      body: JSON.stringify({ url, name }),
    }),
  addText: (projectId: string, name: string, content: string) =>
    request<any>(`/projects/${projectId}/sources/text`, {
      method: "POST",
      body: JSON.stringify({ name, content }),
    }),
  addFigma: (projectId: string, url: string, name: string) =>
    request<any>(`/projects/${projectId}/sources/figma`, {
      method: "POST",
      body: JSON.stringify({ url, name }),
    }),
  getContent: (projectId: string, sourceId: string) =>
    request<any>(`/projects/${projectId}/sources/${sourceId}/content`),
  downloadBlob: async (projectId: string, sourceId: string): Promise<Blob> => {
    const authHeaders = await getAuthorizationHeaders();
    const res = await fetch(`${API_BASE}/projects/${projectId}/sources/${sourceId}/file`, {
      headers: authHeaders,
    });
    if (!res.ok) {
      throw new APIError("Failed to fetch file", res.status);
    }
    return await res.blob();
  },
  reprocess: (projectId: string, sourceId: string) =>
    request<any>(`/projects/${projectId}/sources/${sourceId}/reprocess`, { method: "POST" }),
  delete: (projectId: string, sourceId: string) =>
    request<void>(`/projects/${projectId}/sources/${sourceId}`, { method: "DELETE" }),
};

// ── Chat (SSE streaming) ─────────────────────────────────────────────────────

export interface ChatStreamCallbacks {
  onText: (text: string) => void;
  onCitations: (citations: any[]) => void;
  onMetadata: (meta: any) => void;
  onError: (error: string) => void;
  onDone: () => void;
}

export async function streamChat(
  projectId: string,
  message: string,
  selectedSourceIds: string[],
  modeSlug: string,
  sessionId: string | null,
  callbacks: ChatStreamCallbacks,
): Promise<void> {
  const authHeaders = await getAuthorizationHeaders();
  const res = await fetch(`${API_BASE}/projects/${projectId}/chat/stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...authHeaders,
    },
    body: JSON.stringify({
      message,
      selected_source_ids: selectedSourceIds,
      mode_slug: modeSlug,
      session_id: sessionId,
    }),
  });

  if (!res.ok || !res.body) {
    callbacks.onError("Failed to connect to chat");
    callbacks.onDone();
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const data = line.slice(6).trim();
      if (data === "[DONE]") { callbacks.onDone(); return; }
      try {
        const event = JSON.parse(data);
        switch (event.type) {
          case "text":      callbacks.onText(event.content); break;
          case "citations":  callbacks.onCitations(event.citations); break;
          case "metadata":   callbacks.onMetadata(event); break;
          case "error":      callbacks.onError(event.message); break;
        }
      } catch {}
    }
  }
  callbacks.onDone();
}

// ── Sessions ──────────────────────────────────────────────────────────────────

export const sessionsAPI = {
  list: (projectId: string) => request<any[]>(`/projects/${projectId}/chat/sessions`),
  get: (projectId: string, sessionId: string) =>
    request<any>(`/projects/${projectId}/chat/sessions/${sessionId}`),
  delete: (projectId: string, sessionId: string) =>
    request<void>(`/projects/${projectId}/chat/sessions/${sessionId}`, { method: "DELETE" }),
};

// ── Modes ─────────────────────────────────────────────────────────────────────

export const modesAPI = {
  list: () => request<any[]>("/modes"),
};

// ── Studio ────────────────────────────────────────────────────────────────────

export const studioAPI = {
  generate: (projectId: string, tool: string, sourceIds: string[], topic?: string) =>
    request<any>(`/projects/${projectId}/studio`, {
      method: "POST",
      body: JSON.stringify({
        tool,
        selected_source_ids: sourceIds,
        topic: topic || undefined,
      }),
    }),
};
