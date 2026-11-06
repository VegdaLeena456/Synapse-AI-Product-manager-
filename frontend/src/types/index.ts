/** Shared TypeScript types for Synapse AI frontend */

export interface Project {
  id: string;
  user_id: string;
  name: string;
  description?: string;
  color: string;
  icon: string;
  source_count: number;
  chat_count: number;
  created_at: string;
  updated_at: string;
}

export type SourceType = "pdf" | "docx" | "url" | "youtube" | "text" | "figma" | "document" | "image";
export type SourceStatus = "pending" | "processing" | "ready" | "failed";

export interface Source {
  id: string;
  project_id: string;
  user_id: string;
  name: string;
  type: SourceType;
  status: SourceStatus;
  storage_path?: string;
  file_size_bytes?: number;
  chunk_count: number;
  error_message?: string;
  metadata: Record<string, unknown>;
  task_id?: string;
  created_at: string;
  updated_at: string;
}

export interface Citation {
  chunk_id: string;
  source_id: string;
  source_name: string;
  page_number?: number;
  excerpt: string;
  citation_index: number;
}

export interface Message {
  id: string;
  session_id: string;
  role: "user" | "assistant" | "system";
  content: string;
  selected_source_ids: string[];
  citations: Citation[];
  created_at: string;
}

export interface ChatSession {
  id: string;
  project_id: string;
  user_id: string;
  mode_id?: string;
  title: string;
  messages: Message[];
  created_at: string;
  updated_at: string;
}

export interface Mode {
  id: string;
  name: string;
  slug: string;
  description?: string;
  icon: string;
  color: string;
  is_default: boolean;
  created_at: string;
}

export interface APIResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}
