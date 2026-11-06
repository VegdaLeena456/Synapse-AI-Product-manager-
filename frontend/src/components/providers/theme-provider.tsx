"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

// Workaround for React 19 / Next.js strict script-tag warnings.
// next-themes injects an inline script to evaluate theme before hydration and prevent FOUC,
// which triggers a false-positive console error in React 19 client rendering.
if (process.env.NODE_ENV === "development") {
  const originalError = console.error;
  if (!(console.error as unknown as { __suppressScriptWarning?: boolean }).__suppressScriptWarning) {
    const filteredError = (...args: unknown[]) => {
      if (typeof args[0] === "string" && args[0].includes("Encountered a script tag while rendering React component")) {
        return;
      }
      originalError.apply(console, args);
    };
    (filteredError as unknown as { __suppressScriptWarning: boolean }).__suppressScriptWarning = true;
    console.error = filteredError;
  }
}

export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider {...props}>{children}</NextThemesProvider>;
}
