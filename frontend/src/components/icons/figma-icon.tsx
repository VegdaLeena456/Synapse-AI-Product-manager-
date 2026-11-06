import React from "react";

/**
 * Custom Figma logo icon — lucide-react doesn't include a Figma icon.
 * Accepts size and color props matching lucide's interface.
 */
export function FigmaIcon({ size = 24, color = "currentColor", ...props }: { size?: number; color?: string; [key: string]: any }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* Top-left (red in Figma) */}
      <path d="M5 5.5A3.5 3.5 0 0 1 8.5 2H12v7H8.5A3.5 3.5 0 0 1 5 5.5z" />
      {/* Top-right (orange in Figma) */}
      <path d="M12 2h3.5a3.5 3.5 0 1 1 0 7H12V2z" />
      {/* Middle-left (purple in Figma) */}
      <path d="M12 12.5a3.5 3.5 0 1 1 7 0 3.5 3.5 0 1 1-7 0z" />
      {/* Center-left (blue in Figma) */}
      <path d="M5 12.5A3.5 3.5 0 0 1 8.5 9H12v7H8.5A3.5 3.5 0 0 1 5 12.5z" />
      {/* Bottom-left (green in Figma) */}
      <path d="M5 19.5A3.5 3.5 0 0 1 8.5 16H12v3.5a3.5 3.5 0 1 1-7 0z" />
    </svg>
  );
}

