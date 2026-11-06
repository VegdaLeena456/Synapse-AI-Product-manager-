/**
 * Mode store — the active chat mode (slug) shared between the Header mode
 * selector and the Research Hub page. Persisted to localStorage.
 *
 * The modes themselves are REAL data fetched from GET /modes; this module only
 * holds the selection. MODE_ICON_MAP translates the backend's icon string into
 * a lucide component.
 */
"use client";

import { useSyncExternalStore } from "react";
import {
  Brain, Globe, Smartphone, Palette, FlaskConical, GraduationCap,
} from "lucide-react";

export interface UiMode {
  slug: string;
  name: string;
  icon: React.ElementType;
  color: string;
  description?: string | null;
}

// Backend modes carry an icon STRING (e.g. "Brain") — map to real components.
export const MODE_ICON_MAP: Record<string, React.ElementType> = {
  Brain,
  Globe,
  Smartphone,
  Palette,
  FlaskConical,
  GraduationCap,
};

export function modeIcon(iconName: string): React.ElementType {
  return MODE_ICON_MAP[iconName] || Brain;
}

// ── Tiny external store (same pattern as other useSyncExternalStore usage) ────

const STORAGE_KEY = "synapse:mode";
const listeners = new Set<() => void>();
let slug = "general";

function readStored(): string {
  try {
    if (typeof window !== "undefined") {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) return saved;
    }
  } catch {
    // localStorage unavailable — keep default
  }
  return "general";
}
slug = readStored();

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function setMode(next: string) {
  slug = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // ignore persistence errors
  }
  listeners.forEach((fn) => fn());
}

export function useMode(): string {
  return useSyncExternalStore(subscribe, () => slug, () => "general");
}
