"use client";

import { useEffect } from "react";
import { site } from "@/config/site";

// Workspace pages are client components without route metadata, so every tab would read "RoleCue".
// The page heading doubles as the tab title; the previous title returns when the page unmounts.
export function DocumentTitle({ title }: { title: string }) {
  useEffect(() => {
    const previous = document.title;
    const label = title.trim();
    if (label) document.title = `${label} | ${site.name}`;
    return () => {
      document.title = previous;
    };
  }, [title]);
  return null;
}
