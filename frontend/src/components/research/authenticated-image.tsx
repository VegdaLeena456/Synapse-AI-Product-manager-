"use client";

import type { ImgHTMLAttributes } from "react";
import { useAuthenticatedStorageUrl } from "@/lib/use-authenticated-storage";

type AuthenticatedImageProps = Omit<ImgHTMLAttributes<HTMLImageElement>, "src"> & {
  src?: string;
};

export function AuthenticatedImage({ src, alt, ...props }: AuthenticatedImageProps) {
  const { url, loading, error } = useAuthenticatedStorageUrl(src);

  if (error) {
    return <span role="img" aria-label={alt || "Image unavailable"}>[Image unavailable]</span>;
  }
  if (loading || !url) {
    return <span role="img" aria-label={alt || "Loading image"}>Loading image...</span>;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={url} alt={alt} {...props} />;
}
