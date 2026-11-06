"use client";

import { useState } from "react";
import { X, BookOpen, Globe, Smartphone, Palette, FlaskConical, GraduationCap } from "lucide-react";

interface CreateProjectModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (data: { name: string; description?: string; color: string; icon: string }) => Promise<void>;
}

const ICONS = [
  { name: "BookOpen", icon: BookOpen },
  { name: "Globe", icon: Globe },
  { name: "Smartphone", icon: Smartphone },
  { name: "Palette", icon: Palette },
  { name: "FlaskConical", icon: FlaskConical },
  { name: "GraduationCap", icon: GraduationCap },
];

const COLORS = [
  "#7C3AED", "#0D9488", "#C2410C", "#DB2777",
  "#D97706", "#059669", "#0891B2", "#6366F1",
];

const ICON_MAP: Record<string, React.ElementType> = {
  BookOpen, Globe, Smartphone, Palette, FlaskConical, GraduationCap,
};

export function CreateProjectModal({ open, onClose, onSubmit }: CreateProjectModalProps) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedColor, setSelectedColor] = useState(COLORS[0]);
  const [selectedIcon, setSelectedIcon] = useState("BookOpen");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) { setError("Project name is required"); return; }
    setLoading(true);
    setError("");
    try {
      await onSubmit({ name: name.trim(), description: description.trim() || undefined, color: selectedColor, icon: selectedIcon });
      onClose();
      setName(""); setDescription(""); setSelectedColor(COLORS[0]); setSelectedIcon("BookOpen");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setLoading(false);
    }
  };

  const PreviewIcon = ICON_MAP[selectedIcon] ?? BookOpen;

  const labelStyle: React.CSSProperties = {
    display: "block",
    fontSize: "12px",
    fontWeight: 500,
    color: "var(--text-muted)",
    marginBottom: "6px",
  };

  return (
    <div style={{
      position: "fixed",
      inset: 0,
      zIndex: 50,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "16px",
    }}>
      {/* Backdrop */}
      <div
        onClick={onClose}
        style={{
          position: "absolute",
          inset: 0,
          backgroundColor: "rgba(0,0,0,0.6)",
          backdropFilter: "blur(4px)",
          WebkitBackdropFilter: "blur(4px)",
        }}
      />

      {/* Modal */}
      <div
        style={{
          position: "relative",
          width: "100%",
          maxWidth: "440px",
          borderRadius: "16px",
          border: "1px solid var(--border)",
          backgroundColor: "var(--surface)",
          padding: "24px",
          boxShadow: "0 24px 64px rgba(0,0,0,0.4)",
          animation: "slideUp 0.25s ease-out",
        }}
      >
        {/* Header */}
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "24px" }}>
          <div>
            <h2 style={{ fontSize: "18px", fontWeight: 700, color: "var(--text)", margin: 0 }}>
              New Project
            </h2>
            <p style={{ fontSize: "13px", color: "var(--text-muted)", margin: "4px 0 0 0" }}>
              Create a new research project
            </p>
          </div>
          <button
            onClick={onClose}
            style={{
              display: "flex", alignItems: "center", justifyContent: "center",
              width: "32px", height: "32px", borderRadius: "8px", border: "none",
              backgroundColor: "transparent", color: "var(--text-muted)", cursor: "pointer",
            }}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
          {/* Name */}
          <div>
            <label style={labelStyle}>
              Project Name <span style={{ color: "#f87171" }}>*</span>
            </label>
            <input
              className="input"
              placeholder="e.g. AI Research Papers"
              value={name}
              onChange={e => setName(e.target.value)}
              autoFocus
              maxLength={256}
            />
          </div>

          {/* Description */}
          <div>
            <label style={labelStyle}>
              Description{" "}
              <span style={{ color: "var(--text-subtle)" }}>(optional)</span>
            </label>
            <textarea
              className="input"
              rows={2}
              placeholder="What is this project about?"
              value={description}
              onChange={e => setDescription(e.target.value)}
              maxLength={500}
              style={{ resize: "none" }}
            />
          </div>

          {/* Icon picker */}
          <div>
            <label style={labelStyle}>Icon</label>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {ICONS.map(({ name: iconName, icon: Ic }) => (
                <button
                  key={iconName}
                  type="button"
                  onClick={() => setSelectedIcon(iconName)}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    width: "36px",
                    height: "36px",
                    borderRadius: "8px",
                    border: `1px solid ${selectedIcon === iconName ? "#7C3AED" : "var(--border)"}`,
                    backgroundColor: selectedIcon === iconName ? "rgba(124,58,237,0.1)" : "transparent",
                    color: selectedIcon === iconName ? "#7C3AED" : "var(--text-muted)",
                    cursor: "pointer",
                    transition: "all 0.15s ease",
                  }}
                >
                  <Ic size={16} />
                </button>
              ))}
            </div>
          </div>

          {/* Color picker */}
          <div>
            <label style={labelStyle}>Color</label>
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              {COLORS.map(color => (
                <button
                  key={color}
                  type="button"
                  onClick={() => setSelectedColor(color)}
                  style={{
                    width: "28px",
                    height: "28px",
                    borderRadius: "50%",
                    border: `2px solid ${selectedColor === color ? "white" : "transparent"}`,
                    backgroundColor: color,
                    cursor: "pointer",
                    transform: selectedColor === color ? "scale(1.15)" : "scale(1)",
                    transition: "all 0.15s ease",
                    boxShadow: selectedColor === color ? `0 0 0 2px ${color}` : "none",
                  }}
                />
              ))}
            </div>
          </div>

          {/* Preview */}
          <div style={{
            display: "flex",
            alignItems: "center",
            gap: "12px",
            padding: "12px",
            borderRadius: "10px",
            backgroundColor: "var(--surface-2)",
            border: "1px solid var(--border)",
          }}>
            <div style={{
              width: "36px", height: "36px", borderRadius: "8px", flexShrink: 0,
              backgroundColor: `${selectedColor}20`, color: selectedColor,
              display: "flex", alignItems: "center", justifyContent: "center",
            }}>
              <PreviewIcon size={18} />
            </div>
            <div style={{ minWidth: 0 }}>
              <p style={{ fontSize: "14px", fontWeight: 600, color: "var(--text)", margin: 0 }}>
                {name || "Project Name"}
              </p>
              <p style={{ fontSize: "12px", color: "var(--text-muted)", margin: 0 }}>
                {description || "No description"}
              </p>
            </div>
          </div>

          {error && (
            <p style={{ fontSize: "13px", color: "#f87171", margin: 0 }}>{error}</p>
          )}

          {/* Actions */}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", paddingTop: "4px" }}>
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost"
              style={{ padding: "8px 16px" }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={loading}
              className="btn-primary"
              style={{ minWidth: "130px", padding: "8px 20px", justifyContent: "center" }}
            >
              {loading ? (
                <span style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <span style={{
                    width: "14px", height: "14px", borderRadius: "50%",
                    border: "2px solid rgba(255,255,255,0.3)",
                    borderTopColor: "white",
                    animation: "spin 0.8s linear infinite",
                    flexShrink: 0,
                    display: "inline-block",
                  }} />
                  Creating...
                </span>
              ) : "Create Project"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
